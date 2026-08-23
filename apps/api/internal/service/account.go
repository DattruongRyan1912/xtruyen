package service

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net/mail"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/repository"
	"golang.org/x/crypto/bcrypt"
)

const (
	SessionCookie   = "xtruyen_session"
	CSRFTokenCookie = "xtruyen_csrf"
	DeviceCookie    = "xtruyen_device_id"
)

type AccountService struct {
	store repository.AccountStore
}

func NewAccount(store repository.AccountStore) *AccountService { return &AccountService{store: store} }

func (s *AccountService) Register(ctx context.Context, email, password string) (domain.User, string, error) {
	email, err := normalizeEmail(email)
	if err != nil {
		return domain.User{}, "", err
	}
	if len(password) < 8 || len(password) > 72 {
		return domain.User{}, "", &ServiceError{Status: 400, Code: "INVALID_PASSWORD", Message: "Password must contain 8 to 72 characters"}
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return domain.User{}, "", fmt.Errorf("hash password: %w", err)
	}
	user, err := s.store.CreateUser(ctx, email, string(hash))
	if err != nil {
		return domain.User{}, "", &ServiceError{Status: 409, Code: "EMAIL_UNAVAILABLE", Message: "Email is already registered"}
	}
	token, _, err := s.createSession(ctx, user.ID)
	return user, token, err
}

func (s *AccountService) Login(ctx context.Context, email, password string) (domain.User, string, error) {
	email, err := normalizeEmail(email)
	if err != nil {
		return domain.User{}, "", &ServiceError{Status: 401, Code: "INVALID_CREDENTIALS", Message: "Email or password is incorrect"}
	}
	user, ok, err := s.store.FindUserByEmail(ctx, email)
	if err != nil {
		return domain.User{}, "", err
	}
	if !ok || user.Status != "active" || bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(password)) != nil {
		return domain.User{}, "", &ServiceError{Status: 401, Code: "INVALID_CREDENTIALS", Message: "Email or password is incorrect"}
	}
	token, _, err := s.createSession(ctx, user.ID)
	return user, token, err
}

func (s *AccountService) createSession(ctx context.Context, userID int64) (string, time.Time, error) {
	raw, err := randomToken(32)
	if err != nil {
		return "", time.Time{}, err
	}
	expiresAt := time.Now().UTC().Add(30 * 24 * time.Hour)
	if err := s.store.CreateSession(ctx, userID, hashToken(raw), expiresAt); err != nil {
		return "", time.Time{}, err
	}
	return raw, expiresAt, nil
}

func (s *AccountService) UserFromToken(ctx context.Context, rawToken string) (domain.User, bool, error) {
	if rawToken == "" {
		return domain.User{}, false, nil
	}
	return s.store.FindUserBySession(ctx, hashToken(rawToken))
}

func (s *AccountService) Logout(ctx context.Context, rawToken string) error {
	if rawToken == "" {
		return nil
	}
	return s.store.DeleteSession(ctx, hashToken(rawToken))
}

func (s *AccountService) IssueResetToken(ctx context.Context, email string) (string, error) {
	email, err := normalizeEmail(email)
	if err != nil {
		return "", nil
	}
	user, ok, err := s.store.FindUserByEmail(ctx, email)
	if err != nil || !ok {
		return "", err
	}
	raw, err := randomToken(32)
	if err != nil {
		return "", err
	}
	if err := s.store.CreateResetToken(ctx, user.ID, hashToken(raw), time.Now().UTC().Add(30*time.Minute)); err != nil {
		return "", err
	}
	return raw, nil
}

func (s *AccountService) ResetPassword(ctx context.Context, token, password string) error {
	if len(password) < 8 || len(password) > 72 {
		return &ServiceError{Status: 400, Code: "INVALID_PASSWORD", Message: "Password must contain 8 to 72 characters"}
	}
	userID, ok, err := s.store.ConsumeResetToken(ctx, hashToken(token))
	if err != nil {
		return err
	}
	if !ok {
		return &ServiceError{Status: 400, Code: "INVALID_RESET_TOKEN", Message: "Reset token is invalid or expired"}
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return fmt.Errorf("hash reset password: %w", err)
	}
	return s.store.UpdatePassword(ctx, userID, string(hash))
}

func (s *AccountService) SaveProgress(ctx context.Context, user *domain.User, deviceID, storySlug, chapterSlug string, scrollPosition int) error {
	if len(deviceID) > 100 || strings.TrimSpace(storySlug) == "" || strings.TrimSpace(chapterSlug) == "" || scrollPosition < 0 || scrollPosition > 10000000 {
		return &ServiceError{Status: 400, Code: "INVALID_PROGRESS", Message: "Progress payload is invalid"}
	}
	var userID *int64
	if user != nil {
		userID = &user.ID
	}
	return s.store.UpsertProgress(ctx, userID, deviceID, storySlug, chapterSlug, scrollPosition)
}

func (s *AccountService) Progress(ctx context.Context, user *domain.User, deviceID string, limit int) ([]domain.Progress, error) {
	var userID *int64
	if user != nil {
		userID = &user.ID
	}
	return s.store.ListProgress(ctx, userID, deviceID, limit)
}

func (s *AccountService) Bookmark(ctx context.Context, user *domain.User, storySlug string, enabled bool) error {
	if user == nil {
		return &ServiceError{Status: 401, Code: "AUTH_REQUIRED", Message: "Authentication is required"}
	}
	return s.store.SetBookmark(ctx, user.ID, storySlug, enabled)
}

func (s *AccountService) Bookmarks(ctx context.Context, user *domain.User, limit int) ([]domain.BookmarkItem, error) {
	if user == nil {
		return nil, &ServiceError{Status: 401, Code: "AUTH_REQUIRED", Message: "Authentication is required"}
	}
	return s.store.ListBookmarks(ctx, user.ID, limit)
}

func (s *AccountService) Preferences(ctx context.Context, user *domain.User) (domain.Preferences, error) {
	if user == nil {
		return domain.Preferences{}, &ServiceError{Status: 401, Code: "AUTH_REQUIRED", Message: "Authentication is required"}
	}
	return s.store.GetPreferences(ctx, user.ID)
}

func (s *AccountService) SetPreferences(ctx context.Context, user *domain.User, preferences domain.Preferences) error {
	if user == nil {
		return &ServiceError{Status: 401, Code: "AUTH_REQUIRED", Message: "Authentication is required"}
	}
	if preferences.Theme != "system" && preferences.Theme != "light" && preferences.Theme != "dark" {
		return &ServiceError{Status: 400, Code: "INVALID_THEME", Message: "Theme is invalid"}
	}
	if preferences.Language != "vi" && preferences.Language != "en" {
		return &ServiceError{Status: 400, Code: "INVALID_LANGUAGE", Message: "Language is invalid"}
	}
	return s.store.SetPreferences(ctx, user.ID, preferences)
}

func (s *AccountService) Notifications(ctx context.Context, user *domain.User, limit int) ([]domain.Notification, error) {
	if user == nil {
		return nil, &ServiceError{Status: 401, Code: "AUTH_REQUIRED", Message: "Authentication is required"}
	}
	return s.store.ListNotifications(ctx, user.ID, limit)
}

func (s *AccountService) MarkNotificationRead(ctx context.Context, user *domain.User, notificationID int64) error {
	if user == nil {
		return &ServiceError{Status: 401, Code: "AUTH_REQUIRED", Message: "Authentication is required"}
	}
	return s.store.MarkNotificationRead(ctx, user.ID, notificationID)
}

func (s *AccountService) Engagement(ctx context.Context, user *domain.User, storySlug string) (domain.StoryEngagement, error) {
	if user == nil {
		return domain.StoryEngagement{}, &ServiceError{Status: 401, Code: "AUTH_REQUIRED", Message: "Authentication is required"}
	}
	return s.store.GetEngagement(ctx, user.ID, storySlug)
}

func (s *AccountService) Rate(ctx context.Context, user *domain.User, storySlug string, value int) error {
	if user == nil {
		return &ServiceError{Status: 401, Code: "AUTH_REQUIRED", Message: "Authentication is required"}
	}
	if value < 1 || value > 5 {
		return &ServiceError{Status: 400, Code: "INVALID_RATING", Message: "Rating must be between 1 and 5"}
	}
	return s.store.SetRating(ctx, user.ID, storySlug, value)
}

func (s *AccountService) Comment(ctx context.Context, user *domain.User, storySlug, chapterSlug, body string) (domain.Comment, error) {
	if user == nil {
		return domain.Comment{}, &ServiceError{Status: 401, Code: "AUTH_REQUIRED", Message: "Authentication is required"}
	}
	body = strings.TrimSpace(body)
	if len([]rune(body)) < 1 || len([]rune(body)) > 2000 {
		return domain.Comment{}, &ServiceError{Status: 400, Code: "INVALID_COMMENT", Message: "Comment must contain 1 to 2000 characters"}
	}
	return s.store.AddComment(ctx, user.ID, storySlug, chapterSlug, body)
}

func (s *AccountService) Comments(ctx context.Context, storySlug, chapterSlug string, limit int) ([]domain.Comment, error) {
	return s.store.ListComments(ctx, storySlug, chapterSlug, limit)
}

func normalizeEmail(value string) (string, error) {
	email := strings.ToLower(strings.TrimSpace(value))
	parsed, err := mail.ParseAddress(email)
	if err != nil || parsed.Address != email || len(email) > 320 {
		return "", &ServiceError{Status: 400, Code: "INVALID_EMAIL", Message: "Email address is invalid"}
	}
	return email, nil
}

func randomToken(size int) (string, error) {
	value := make([]byte, size)
	if _, err := rand.Read(value); err != nil {
		return "", fmt.Errorf("generate token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(value), nil
}

func hashToken(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])
}
