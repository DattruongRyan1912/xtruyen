package repository

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

func (r *Repository) SetFeedbackStatusForTest(id int64, status string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	for i := range r.feedback {
		if r.feedback[i].ID == id {
			r.feedback[i].Status = status
			return nil
		}
	}
	return domain.ErrNotFound
}

func (r *Repository) buildAdminUserItemLocked(u domain.User, now time.Time) domain.AdminUserItem {
	meta := r.userMeta[u.ID]
	var bannedByEmail string
	if meta.bannedBy != nil {
		if banner, ok := r.users[*meta.bannedBy]; ok {
			bannedByEmail = banner.Email
		}
	}
	activeSessions := 0
	for _, s := range r.sessions {
		if s.userID == u.ID && s.revokedAt == nil && s.expiresAt.After(now) {
			activeSessions++
		}
	}
	return domain.AdminUserItem{
		ID:                 u.ID,
		Email:              u.Email,
		Role:               u.Role,
		Status:             u.Status,
		CreatedAt:          u.CreatedAt,
		LastActiveAt:       meta.lastActiveAt,
		BannedAt:           meta.bannedAt,
		BannedBy:           meta.bannedBy,
		BannedByEmail:      bannedByEmail,
		BanReason:          meta.banReason,
		ActiveSessionCount: activeSessions,
	}
}

func (r *Repository) recordAuditLocked(ctx context.Context, actorID *int64, actorRole, action, resourceType, resourceID string, changes, metadata map[string]any) {
	id := r.nextAuditID
	r.nextAuditID++
	var actorCopy *int64
	var actorEmail string
	if actorID != nil {
		v := *actorID
		actorCopy = &v
		if u, ok := r.users[v]; ok {
			actorEmail = u.Email
			if actorRole == "" {
				actorRole = u.Role
			}
		}
	}
	if changes == nil {
		changes = map[string]any{}
	}
	if metadata == nil {
		metadata = map[string]any{}
	}
	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	r.auditLogs = append(r.auditLogs, domain.AdminAuditLogItem{
		ID:           id,
		ActorUserID:  actorCopy,
		ActorEmail:   actorEmail,
		ActorRole:    actorRole,
		Action:       action,
		ResourceType: resourceType,
		ResourceID:   resourceID,
		IPAddress:    reqMeta.IPAddress,
		UserAgent:    reqMeta.UserAgent,
		RequestID:    reqMeta.RequestID,
		Changes:      changes,
		Metadata:     metadata,
		CreatedAt:    time.Now().UTC(),
	})
}

func (r *Repository) ListAdminUsers(_ context.Context, filter domain.AdminUserFilter) (domain.AdminUserList, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 20
	}
	q := strings.ToLower(strings.TrimSpace(filter.Query))
	roleFilter := strings.TrimSpace(filter.Role)
	statusFilter := strings.TrimSpace(filter.Status)
	now := time.Now().UTC()

	items := make([]domain.AdminUserItem, 0, len(r.users))
	for _, u := range r.users {
		if q != "" && !strings.Contains(strings.ToLower(u.Email), q) {
			continue
		}
		if roleFilter != "" && u.Role != roleFilter {
			continue
		}
		if statusFilter != "" && u.Status != statusFilter {
			continue
		}
		items = append(items, r.buildAdminUserItemLocked(u, now))
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].CreatedAt.Equal(items[j].CreatedAt) {
			return items[i].ID > items[j].ID
		}
		return items[i].CreatedAt.After(items[j].CreatedAt)
	})
	total := len(items)
	start, end, totalPages := paginateBounds(total, page, limit)
	return domain.AdminUserList{
		Items:      items[start:end],
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (r *Repository) GetAdminUserDetail(_ context.Context, userID int64) (domain.AdminUserDetail, bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	u, ok := r.users[userID]
	if !ok {
		return domain.AdminUserDetail{}, false, nil
	}
	now := time.Now().UTC()
	sessions := make([]domain.AdminUserSession, 0)
	for _, s := range r.sessions {
		if s.userID != userID {
			continue
		}
		sessions = append(sessions, domain.AdminUserSession{
			ID:         s.id,
			CreatedAt:  s.createdAt,
			LastUsedAt: s.lastUsedAt,
			ExpiresAt:  s.expiresAt,
			RevokedAt:  s.revokedAt,
			IPAddress:  s.ipAddress,
			UserAgent:  s.userAgent,
			Active:     s.revokedAt == nil && s.expiresAt.After(now),
		})
	}
	sort.Slice(sessions, func(i, j int) bool {
		if sessions[i].CreatedAt.Equal(sessions[j].CreatedAt) {
			return sessions[i].ID > sessions[j].ID
		}
		return sessions[i].CreatedAt.After(sessions[j].CreatedAt)
	})
	return domain.AdminUserDetail{
		User:     r.buildAdminUserItemLocked(u, now),
		Sessions: sessions,
	}, true, nil
}

func (r *Repository) UpdateAdminUserRole(ctx context.Context, targetID int64, newRole, reason string, actor domain.User) (domain.AdminUserItem, error) {
	if !isValidUserRole(newRole) {
		return domain.AdminUserItem{}, fmt.Errorf("%w: invalid role", domain.ErrInvalidInput)
	}
	if targetID == actor.ID {
		return domain.AdminUserItem{}, domain.ErrSelfActionForbidden
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	target, ok := r.users[targetID]
	if !ok {
		return domain.AdminUserItem{}, domain.ErrNotFound
	}
	if !canActorManageUserRole(actor.Role, target.Role) || !canActorAssignRole(actor.Role, newRole) {
		return domain.AdminUserItem{}, domain.ErrPrivilegeEscalationDenied
	}
	oldRole := target.Role
	target.Role = newRole
	r.users[targetID] = target
	actorID := actor.ID
	r.recordAuditLocked(ctx, &actorID, actor.Role, "user.role_updated", "user", strconv.FormatInt(targetID, 10),
		map[string]any{"role": map[string]any{"from": oldRole, "to": newRole}},
		map[string]any{"reason": strings.TrimSpace(reason)},
	)
	return r.buildAdminUserItemLocked(target, time.Now().UTC()), nil
}

func (r *Repository) BanAdminUser(ctx context.Context, targetID int64, reason string, actor domain.User) (domain.AdminBanUserResult, error) {
	if targetID == actor.ID {
		return domain.AdminBanUserResult{}, domain.ErrSelfActionForbidden
	}
	reason = strings.TrimSpace(reason)
	if reason == "" || len([]rune(reason)) > 500 {
		return domain.AdminBanUserResult{}, fmt.Errorf("%w: ban reason is required", domain.ErrInvalidInput)
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	target, ok := r.users[targetID]
	if !ok {
		return domain.AdminBanUserResult{}, domain.ErrNotFound
	}
	if !canActorManageUserRole(actor.Role, target.Role) {
		return domain.AdminBanUserResult{}, domain.ErrPrivilegeEscalationDenied
	}
	now := time.Now().UTC()
	oldStatus := target.Status
	target.Status = "banned"
	r.users[targetID] = target
	meta := r.userMeta[targetID]
	meta.bannedAt = &now
	actorID := actor.ID
	meta.bannedBy = &actorID
	meta.banReason = reason
	r.userMeta[targetID] = meta

	revoked := 0
	for k, s := range r.sessions {
		if s.userID == targetID && s.revokedAt == nil {
			s.revokedAt = &now
			r.sessions[k] = s
			revoked++
		}
	}
	r.recordAuditLocked(ctx, &actorID, actor.Role, "user.banned", "user", strconv.FormatInt(targetID, 10),
		map[string]any{"status": map[string]any{"from": oldStatus, "to": "banned"}},
		map[string]any{"reason": reason, "revokedSessions": revoked},
	)
	return domain.AdminBanUserResult{
		User:            r.buildAdminUserItemLocked(target, now),
		RevokedSessions: revoked,
	}, nil
}

func (r *Repository) UnbanAdminUser(ctx context.Context, targetID int64, reason string, actor domain.User) (domain.AdminUserItem, error) {
	if targetID == actor.ID {
		return domain.AdminUserItem{}, domain.ErrSelfActionForbidden
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	target, ok := r.users[targetID]
	if !ok {
		return domain.AdminUserItem{}, domain.ErrNotFound
	}
	if !canActorManageUserRole(actor.Role, target.Role) {
		return domain.AdminUserItem{}, domain.ErrPrivilegeEscalationDenied
	}
	oldStatus := target.Status
	target.Status = "active"
	r.users[targetID] = target
	meta := r.userMeta[targetID]
	meta.bannedAt = nil
	meta.bannedBy = nil
	meta.banReason = ""
	r.userMeta[targetID] = meta

	actorID := actor.ID
	r.recordAuditLocked(ctx, &actorID, actor.Role, "user.unbanned", "user", strconv.FormatInt(targetID, 10),
		map[string]any{"status": map[string]any{"from": oldStatus, "to": "active"}},
		map[string]any{"reason": strings.TrimSpace(reason)},
	)
	return r.buildAdminUserItemLocked(target, time.Now().UTC()), nil
}

func (r *Repository) RevokeAdminUserSessions(ctx context.Context, targetID int64, reason string, actor domain.User) (int, error) {
	if targetID == actor.ID {
		return 0, domain.ErrSelfActionForbidden
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	target, ok := r.users[targetID]
	if !ok {
		return 0, domain.ErrNotFound
	}
	if !canActorManageUserRole(actor.Role, target.Role) {
		return 0, domain.ErrPrivilegeEscalationDenied
	}
	now := time.Now().UTC()
	revoked := 0
	for k, s := range r.sessions {
		if s.userID == targetID && s.revokedAt == nil {
			s.revokedAt = &now
			r.sessions[k] = s
			revoked++
		}
	}
	actorID := actor.ID
	r.recordAuditLocked(ctx, &actorID, actor.Role, "user.sessions_revoked", "user", strconv.FormatInt(targetID, 10),
		nil,
		map[string]any{"reason": strings.TrimSpace(reason), "revokedCount": revoked},
	)
	return revoked, nil
}

func (r *Repository) buildAdminFeedbackItemLocked(fb domain.Feedback) domain.AdminFeedbackItem {
	meta, hasMeta := r.feedbackMeta[fb.ID]
	if !hasMeta {
		meta = memoryFeedbackMeta{
			targetType: "general",
			reportType: "other",
			priority:   "normal",
			updatedAt:  fb.CreatedAt,
			version:    1,
		}
	}
	var userEmail, assignedEmail, resolvedEmail string
	if meta.userID != nil {
		if u, ok := r.users[*meta.userID]; ok {
			userEmail = u.Email
		}
	}
	if meta.assignedTo != nil {
		if u, ok := r.users[*meta.assignedTo]; ok {
			assignedEmail = u.Email
		}
	}
	if meta.resolvedBy != nil {
		if u, ok := r.users[*meta.resolvedBy]; ok {
			resolvedEmail = u.Email
		}
	}
	return domain.AdminFeedbackItem{
		ID:              fb.ID,
		UserID:          meta.userID,
		Email:           meta.email,
		UserEmail:       userEmail,
		Category:        fb.Category,
		Body:            fb.Body,
		Status:          domain.NormalizeFeedbackStatus(fb.Status),
		TargetType:      meta.targetType,
		StoryID:         meta.storyID,
		StorySlug:       meta.storySlug,
		StoryTitle:      meta.storyTitle,
		ChapterID:       meta.chapterID,
		ChapterSlug:     meta.chapterSlug,
		AudioTrackID:    meta.audioTrackID,
		ReportType:      meta.reportType,
		Priority:        meta.priority,
		AssignedTo:      meta.assignedTo,
		AssignedToEmail: assignedEmail,
		ResolvedBy:      meta.resolvedBy,
		ResolvedByEmail: resolvedEmail,
		ResolutionNote:  meta.resolutionNote,
		Version:         meta.version,
		CreatedAt:       fb.CreatedAt,
		UpdatedAt:       meta.updatedAt,
		ResolvedAt:      meta.resolvedAt,
		ClosedAt:        meta.closedAt,
	}
}

func (r *Repository) ListAdminFeedback(_ context.Context, filter domain.AdminFeedbackFilter) (domain.AdminFeedbackList, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 20
	}
	q := strings.ToLower(strings.TrimSpace(filter.Query))
	items := make([]domain.AdminFeedbackItem, 0, len(r.feedback))
	for _, fb := range r.feedback {
		item := r.buildAdminFeedbackItemLocked(fb)
		if filter.Status != "" {
			want := domain.NormalizeFeedbackStatus(filter.Status)
			if item.Status != want && fb.Status != filter.Status {
				continue
			}
		}
		if filter.Category != "" && item.Category != filter.Category {
			continue
		}
		if filter.ReportType != "" && item.ReportType != filter.ReportType {
			continue
		}
		if filter.Priority != "" && item.Priority != filter.Priority {
			continue
		}
		if q != "" {
			haystack := strings.ToLower(item.Body + " " + item.Email + " " + item.UserEmail + " " + item.ResolutionNote + " " + item.StoryTitle + " " + item.StorySlug)
			if !strings.Contains(haystack, q) {
				continue
			}
		}
		items = append(items, item)
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].CreatedAt.Equal(items[j].CreatedAt) {
			return items[i].ID > items[j].ID
		}
		return items[i].CreatedAt.After(items[j].CreatedAt)
	})
	total := len(items)
	start, end, totalPages := paginateBounds(total, page, limit)
	return domain.AdminFeedbackList{
		Items:      items[start:end],
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (r *Repository) GetAdminFeedback(_ context.Context, id int64) (domain.AdminFeedbackItem, bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	for _, fb := range r.feedback {
		if fb.ID == id {
			return r.buildAdminFeedbackItemLocked(fb), true, nil
		}
	}
	return domain.AdminFeedbackItem{}, false, nil
}

func (r *Repository) UpdateAdminFeedback(ctx context.Context, id int64, input domain.AdminFeedbackUpdateInput, actor domain.User) (domain.AdminFeedbackItem, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	idx := -1
	for i := range r.feedback {
		if r.feedback[i].ID == id {
			idx = i
			break
		}
	}
	if idx == -1 {
		return domain.AdminFeedbackItem{}, domain.ErrNotFound
	}
	fb := r.feedback[idx]
	meta, hasMeta := r.feedbackMeta[id]
	if !hasMeta {
		meta = memoryFeedbackMeta{
			targetType: "general",
			reportType: "other",
			priority:   "normal",
			updatedAt:  fb.CreatedAt,
			version:    1,
		}
	}

	changes := map[string]any{}
	if input.Status != nil {
		nextStatus := strings.TrimSpace(*input.Status)
		if !isValidFeedbackStatus(nextStatus) {
			return domain.AdminFeedbackItem{}, fmt.Errorf("%w: invalid feedback status", domain.ErrInvalidInput)
		}
		if nextStatus == "fixed" || nextStatus == "closed" {
			if input.ResolutionNote == nil || strings.TrimSpace(*input.ResolutionNote) == "" {
				return domain.AdminFeedbackItem{}, fmt.Errorf("%w: resolutionNote required", domain.ErrInvalidInput)
			}
		}
		changes["status"] = map[string]any{"from": domain.NormalizeFeedbackStatus(fb.Status), "to": nextStatus}
		fb.Status = nextStatus
		if nextStatus == "fixed" || nextStatus == "closed" {
			now := time.Now().UTC()
			actorID := actor.ID
			meta.resolvedAt = &now
			meta.resolvedBy = &actorID
			if nextStatus == "closed" {
				meta.closedAt = &now
			}
		}
	}
	if input.Priority != nil {
		nextPrio := strings.TrimSpace(*input.Priority)
		if !isValidFeedbackPriority(nextPrio) {
			return domain.AdminFeedbackItem{}, fmt.Errorf("%w: invalid feedback priority", domain.ErrInvalidInput)
		}
		changes["priority"] = map[string]any{"from": meta.priority, "to": nextPrio}
		meta.priority = nextPrio
	}
	if input.ClearAssignee {
		meta.assignedTo = nil
		changes["assignedTo"] = nil
	} else if input.AssignedTo != nil {
		if _, ok := r.users[*input.AssignedTo]; !ok {
			return domain.AdminFeedbackItem{}, domain.ErrInvalidAssignee
		}
		v := *input.AssignedTo
		meta.assignedTo = &v
		changes["assignedTo"] = v
	}
	if input.ResolutionNote != nil {
		meta.resolutionNote = strings.TrimSpace(*input.ResolutionNote)
		changes["resolutionNote"] = meta.resolutionNote
	}

	meta.updatedAt = time.Now().UTC()
	if meta.version < 1 {
		meta.version = 1
	}
	meta.version++
	r.feedback[idx] = fb
	r.feedbackMeta[id] = meta

	actorID := actor.ID
	r.recordAuditLocked(ctx, &actorID, actor.Role, "feedback.updated", "feedback", strconv.FormatInt(id, 10), changes, nil)
	return r.buildAdminFeedbackItemLocked(fb), nil
}

func (r *Repository) ListAdminAuditLogs(_ context.Context, filter domain.AdminAuditLogFilter) (domain.AdminAuditLogList, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 25
	}
	q := strings.ToLower(strings.TrimSpace(filter.Query))
	items := make([]domain.AdminAuditLogItem, 0, len(r.auditLogs))
	for _, entry := range r.auditLogs {
		if filter.Action != "" && entry.Action != filter.Action {
			continue
		}
		if filter.ResourceType != "" && entry.ResourceType != filter.ResourceType {
			continue
		}
		if filter.ActorID != nil && (entry.ActorUserID == nil || *entry.ActorUserID != *filter.ActorID) {
			continue
		}
		if filter.From != nil && entry.CreatedAt.Before(*filter.From) {
			continue
		}
		if filter.To != nil && entry.CreatedAt.After(*filter.To) {
			continue
		}
		actorEmail := entry.ActorEmail
		if actorEmail == "" && entry.ActorUserID != nil {
			if u, ok := r.users[*entry.ActorUserID]; ok {
				actorEmail = u.Email
			}
		}
		if q != "" {
			haystack := strings.ToLower(entry.Action + " " + entry.ResourceType + " " + entry.ResourceID + " " + actorEmail)
			if !strings.Contains(haystack, q) {
				continue
			}
		}
		out := entry
		out.ActorEmail = actorEmail
		out.Changes = domain.RedactAuditMap(entry.Changes)
		out.Metadata = domain.RedactAuditMap(entry.Metadata)
		items = append(items, out)
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].CreatedAt.Equal(items[j].CreatedAt) {
			return items[i].ID > items[j].ID
		}
		return items[i].CreatedAt.After(items[j].CreatedAt)
	})
	total := len(items)
	start, end, totalPages := paginateBounds(total, page, limit)
	return domain.AdminAuditLogList{
		Items:      items[start:end],
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (r *Repository) RecordAdminAuditLog(ctx context.Context, actorID *int64, actorRole, action, resourceType, resourceID string, metadata map[string]any) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.recordAuditLocked(ctx, actorID, actorRole, action, resourceType, resourceID, nil, metadata)
	return nil
}

func (r *Repository) RecordStoryView(_ context.Context, storySlug, chapterSlug string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.stories[storySlug]
	if !ok || s.DeletedAt != nil || r.hidden[storySlug] || (s.Visibility != "" && s.Visibility != "public") {
		return domain.ErrNotFound
	}
	if chapterSlug != "" {
		foundCh := false
		for _, ch := range s.Chapters {
			if ch.Slug == chapterSlug && ch.DeletedAt == nil {
				vis := r.chapterVisibility[chapterKey(storySlug, chapterSlug)]
				if vis == "" {
					vis = ch.Visibility
				}
				if vis == "" || vis == "public" {
					foundCh = true
					break
				}
			}
		}
		if !foundCh {
			return domain.ErrNotFound
		}
	}
	dateStr := time.Now().UTC().Format("2006-01-02")
	key := dateStr + ":" + storySlug + ":" + chapterSlug
	rec, exists := r.dailyViews[key]
	if !exists {
		rec = &memoryDailyView{
			date:        dateStr,
			storySlug:   storySlug,
			chapterSlug: chapterSlug,
		}
		r.dailyViews[key] = rec
	}
	rec.viewCount++
	s.Views++
	s.ViewCount++
	r.stories[storySlug] = s
	return nil
}

func (r *Repository) GetAdminAnalyticsOverview(_ context.Context, days int) (domain.AdminAnalyticsOverview, error) {
	if days < 1 || days > 366 {
		days = 14
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	now := time.Now().UTC()
	toDate := now.Format("2006-01-02")
	fromDate := now.AddDate(0, 0, -(days - 1)).Format("2006-01-02")

	dailyMap := make(map[string]*domain.AdminDailyViewPoint)
	periodByStory := make(map[string]int64)
	for _, dv := range r.dailyViews {
		if dv.date < fromDate || dv.date > toDate {
			continue
		}
		pt, ok := dailyMap[dv.date]
		if !ok {
			pt = &domain.AdminDailyViewPoint{Date: dv.date}
			dailyMap[dv.date] = pt
		}
		pt.Views += dv.viewCount
		pt.UniqueReaders += dv.uniqueReaderCount
		periodByStory[dv.storySlug] += dv.viewCount
	}
	dailyViews := make([]domain.AdminDailyViewPoint, 0, len(dailyMap))
	for _, pt := range dailyMap {
		dailyViews = append(dailyViews, *pt)
	}
	sort.Slice(dailyViews, func(i, j int) bool { return dailyViews[i].Date < dailyViews[j].Date })

	topStories := make([]domain.AdminTopStoryStat, 0)
	statusCounts := make(map[string]int64)
	visCounts := make(map[string]int64)
	var dueChapters, scheduledChapters int64

	for _, s := range r.stories {
		if s.DeletedAt != nil {
			continue
		}
		vis := s.Visibility
		if vis == "" {
			vis = "public"
		}
		statusCounts[s.Status]++
		visCounts[vis]++
		totalV := s.ViewCount
		if totalV == 0 && s.Views > 0 {
			totalV = int64(s.Views)
		}
		var activeChapters int64
		for _, ch := range s.Chapters {
			if ch.DeletedAt == nil {
				activeChapters++
			}
		}
		if activeChapters == 0 && s.ChapterCount > 0 {
			activeChapters = int64(s.ChapterCount)
		}
		ratingAvg := s.RatingAverage
		if ratingAvg == 0 && s.Rating > 0 {
			ratingAvg = s.Rating
		}
		topStories = append(topStories, domain.AdminTopStoryStat{
			ID:            s.ID,
			Slug:          s.Slug,
			Title:         s.Title,
			Author:        s.Author.Name,
			Status:        s.Status,
			Visibility:    vis,
			PeriodViews:   periodByStory[s.Slug],
			TotalViews:    totalV,
			ViewCount:     totalV,
			TotalChapters: activeChapters,
			RatingAverage: ratingAvg,
			HasAudio:      s.HasAudio,
		})
		for _, ch := range s.Chapters {
			if ch.DeletedAt != nil {
				continue
			}
			key := chapterKey(s.Slug, ch.Slug)
			cVis := r.chapterVisibility[key]
			if cVis == "" {
				cVis = ch.Visibility
			}
			if cVis == "draft" {
				if sched := r.chapterSchedules[key]; sched != nil {
					scheduledChapters++
					if !sched.After(now) {
						dueChapters++
					}
				}
			}
		}
	}
	sort.Slice(topStories, func(i, j int) bool {
		if topStories[i].PeriodViews == topStories[j].PeriodViews {
			return topStories[i].TotalViews > topStories[j].TotalViews
		}
		return topStories[i].PeriodViews > topStories[j].PeriodViews
	})
	if len(topStories) > 10 {
		topStories = topStories[:10]
	}

	genreBreakdown := make([]domain.AdminGenreBreakdownItem, 0, len(r.genres))
	for _, g := range r.genres {
		if g.DeletedAt != nil {
			continue
		}
		genreBreakdown = append(genreBreakdown, domain.AdminGenreBreakdownItem{
			Slug:       g.Slug,
			Name:       g.Name,
			StoryCount: int64(r.taxonomyStoryCountLocked("genres", g.Slug)),
		})
	}
	sort.Slice(genreBreakdown, func(i, j int) bool {
		if genreBreakdown[i].StoryCount == genreBreakdown[j].StoryCount {
			return genreBreakdown[i].Name < genreBreakdown[j].Name
		}
		return genreBreakdown[i].StoryCount > genreBreakdown[j].StoryCount
	})

	statusBreakdown := make([]domain.AdminStatusBreakdownItem, 0, len(statusCounts))
	for k, v := range statusCounts {
		statusBreakdown = append(statusBreakdown, domain.AdminStatusBreakdownItem{Status: k, Count: v})
	}
	sort.Slice(statusBreakdown, func(i, j int) bool { return statusBreakdown[i].Status < statusBreakdown[j].Status })

	visBreakdown := make([]domain.AdminVisibilityBreakdownItem, 0, len(visCounts))
	for k, v := range visCounts {
		visBreakdown = append(visBreakdown, domain.AdminVisibilityBreakdownItem{Visibility: k, Count: v})
	}
	sort.Slice(visBreakdown, func(i, j int) bool { return visBreakdown[i].Visibility < visBreakdown[j].Visibility })

	schedStatus := "healthy"
	if dueChapters > 0 {
		schedStatus = "attention"
	}

	return domain.AdminAnalyticsOverview{
		Days:                days,
		FromDate:            fromDate,
		ToDate:              toDate,
		DailyViews:          dailyViews,
		TopStories:          topStories,
		GenreBreakdown:      genreBreakdown,
		StatusBreakdown:     statusBreakdown,
		VisibilityBreakdown: visBreakdown,
		Health: domain.AdminHealthSnapshot{
			CheckedAt: now,
			Postgres: domain.AdminPostgresHealth{
				Status: "healthy",
				Mode:   "memory",
			},
			Scheduler: domain.AdminSchedulerHealth{
				Status:            schedStatus,
				DueChapters:       dueChapters,
				ScheduledDueCount: dueChapters,
				ScheduledChapters: scheduledChapters,
			},
		},
	}, nil
}

func (r *Repository) GetAdminSEOOps(_ context.Context) (domain.AdminSEOOpsSnapshot, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	now := time.Now().UTC()
	var publicStories, publicChapters, activeGenres, activeTags, dueCount int64

	for _, s := range r.stories {
		if s.DeletedAt != nil {
			continue
		}
		sVis := s.Visibility
		if sVis == "" {
			sVis = "public"
		}
		storyPublic := !r.hidden[s.Slug] && sVis == "public"
		if storyPublic {
			publicStories++
		}
		for _, ch := range s.Chapters {
			if ch.DeletedAt != nil {
				continue
			}
			key := chapterKey(s.Slug, ch.Slug)
			cVis := r.chapterVisibility[key]
			if cVis == "" {
				cVis = ch.Visibility
			}
			if cVis == "" {
				cVis = "public"
			}
			if storyPublic && cVis == "public" {
				publicChapters++
			}
			if cVis == "draft" {
				if sched := r.chapterSchedules[key]; sched != nil && !sched.After(now) {
					dueCount++
				}
			}
		}
	}
	for _, g := range r.genres {
		if g.DeletedAt == nil {
			activeGenres++
		}
	}
	for _, t := range r.tags {
		if t.DeletedAt == nil {
			activeTags++
		}
	}

	staticRoutes := []string{"/", "/truyen/", "/audio/", "/feedback/"}
	disallowedRoutes := []string{"/account/", "/admin/", "/history", "/v1/", "/api/"}
	return domain.AdminSEOOpsSnapshot{
		PublicStories:        publicStories,
		PublicChapters:       publicChapters,
		ActiveGenres:         activeGenres,
		ActiveTags:           activeTags,
		StaticRoutes:         staticRoutes,
		EstimatedSitemapUrls: int64(len(staticRoutes)) + activeGenres + publicStories + publicChapters,
		DisallowedRoutes:     disallowedRoutes,
		ScheduledDueCount:    dueCount,
		CheckedAt:            now,
	}, nil
}

func isValidUserRole(role string) bool {
	switch role {
	case "reader", "editor", "moderator", "admin", "super_admin":
		return true
	default:
		return false
	}
}

func canActorManageUserRole(actorRole, targetRole string) bool {
	if actorRole == "super_admin" {
		return true
	}
	if actorRole == "admin" {
		return targetRole == "reader" || targetRole == "editor" || targetRole == "moderator"
	}
	return false
}

func canActorAssignRole(actorRole, newRole string) bool {
	if actorRole == "super_admin" {
		return isValidUserRole(newRole)
	}
	if actorRole == "admin" {
		return newRole == "reader" || newRole == "editor" || newRole == "moderator"
	}
	return false
}

func isValidFeedbackStatus(status string) bool {
	switch status {
	case "new", "triaged", "in_progress", "fixed", "closed", "spam":
		return true
	default:
		return false
	}
}

func isValidFeedbackPriority(priority string) bool {
	switch priority {
	case "low", "normal", "high", "urgent":
		return true
	default:
		return false
	}
}

func paginateBounds(total, page, limit int) (int, int, int) {
	start := (page - 1) * limit
	if start > total {
		start = total
	}
	end := start + limit
	if end > total {
		end = total
	}
	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}
	return start, end, totalPages
}
