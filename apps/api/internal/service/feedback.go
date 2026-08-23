package service

import (
	"context"
	"strings"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

func (s *AccountService) Feedback(ctx context.Context, user *domain.User, email, category, body string) (domain.Feedback, error) {
	category = strings.ToLower(strings.TrimSpace(category))
	if category != "bug" && category != "content" && category != "suggestion" && category != "other" {
		return domain.Feedback{}, &ServiceError{Status: 400, Code: "INVALID_FEEDBACK_CATEGORY", Message: "Feedback category is invalid"}
	}
	body = strings.TrimSpace(body)
	if len([]rune(body)) < 1 || len([]rune(body)) > 4000 {
		return domain.Feedback{}, &ServiceError{Status: 400, Code: "INVALID_FEEDBACK", Message: "Feedback must contain 1 to 4000 characters"}
	}
	var userID *int64
	if user != nil {
		userID = &user.ID
	}
	return s.store.CreateFeedback(ctx, userID, strings.TrimSpace(email), category, body)
}
