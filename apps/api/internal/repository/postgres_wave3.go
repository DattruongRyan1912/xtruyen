package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
	"github.com/jackc/pgx/v5"
)

func scanAdminUserItem(scanner interface{ Scan(...any) error }) (domain.AdminUserItem, error) {
	var item domain.AdminUserItem
	var lastActiveAt, bannedAt sql.NullTime
	var bannedBy sql.NullInt64
	if err := scanner.Scan(
		&item.ID,
		&item.Email,
		&item.Role,
		&item.Status,
		&item.CreatedAt,
		&lastActiveAt,
		&bannedAt,
		&bannedBy,
		&item.BannedByEmail,
		&item.BanReason,
		&item.ActiveSessionCount,
	); err != nil {
		return domain.AdminUserItem{}, err
	}
	if lastActiveAt.Valid {
		t := lastActiveAt.Time
		item.LastActiveAt = &t
	}
	if bannedAt.Valid {
		t := bannedAt.Time
		item.BannedAt = &t
	}
	if bannedBy.Valid {
		v := bannedBy.Int64
		item.BannedBy = &v
	}
	return item, nil
}

const adminUserSelectSQL = `
	SELECT u.id, u.email, u.role, u.status, u.created_at,
	       u.last_active_at, u.banned_at, u.banned_by,
	       COALESCE(b.email, ''), COALESCE(u.ban_reason, ''),
	       (SELECT COUNT(*)::int FROM sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > now()) AS active_session_count
	FROM users u
	LEFT JOIN users b ON b.id = u.banned_by`

func (p *Postgres) ListAdminUsers(ctx context.Context, filter domain.AdminUserFilter) (domain.AdminUserList, error) {
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 20
	}
	offset := (page - 1) * limit

	whereClauses := []string{"1=1"}
	args := make([]any, 0)
	argIdx := 1
	if q := strings.TrimSpace(filter.Query); q != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("u.email ILIKE $%d", argIdx))
		args = append(args, "%"+q+"%")
		argIdx++
	}
	if role := strings.TrimSpace(filter.Role); role != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("u.role = $%d", argIdx))
		args = append(args, role)
		argIdx++
	}
	if status := strings.TrimSpace(filter.Status); status != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("u.status = $%d", argIdx))
		args = append(args, status)
		argIdx++
	}
	whereSQL := strings.Join(whereClauses, " AND ")

	var total int
	if err := p.pool.QueryRow(ctx, fmt.Sprintf(`SELECT COUNT(*) FROM users u WHERE %s`, whereSQL), args...).Scan(&total); err != nil {
		return domain.AdminUserList{}, fmt.Errorf("count admin users: %w", err)
	}

	query := fmt.Sprintf(`%s WHERE %s ORDER BY u.created_at DESC, u.id DESC LIMIT $%d OFFSET $%d`, adminUserSelectSQL, whereSQL, argIdx, argIdx+1)
	rows, err := p.pool.Query(ctx, query, append(args, limit, offset)...)
	if err != nil {
		return domain.AdminUserList{}, fmt.Errorf("list admin users: %w", err)
	}
	defer rows.Close()

	items := make([]domain.AdminUserItem, 0)
	for rows.Next() {
		item, scanErr := scanAdminUserItem(rows)
		if scanErr != nil {
			return domain.AdminUserList{}, fmt.Errorf("scan admin user: %w", scanErr)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return domain.AdminUserList{}, err
	}

	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}
	return domain.AdminUserList{
		Items:      items,
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (p *Postgres) GetAdminUserDetail(ctx context.Context, userID int64) (domain.AdminUserDetail, bool, error) {
	user, err := scanAdminUserItem(p.pool.QueryRow(ctx, adminUserSelectSQL+` WHERE u.id = $1`, userID))
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminUserDetail{}, false, nil
	}
	if err != nil {
		return domain.AdminUserDetail{}, false, fmt.Errorf("get admin user: %w", err)
	}

	rows, err := p.pool.Query(ctx, `
		SELECT id, created_at, last_used_at, expires_at, revoked_at,
		       COALESCE(host(ip_address), ''), COALESCE(user_agent, ''),
		       (revoked_at IS NULL AND expires_at > now()) AS active
		FROM sessions
		WHERE user_id = $1
		ORDER BY created_at DESC, id DESC`, userID)
	if err != nil {
		return domain.AdminUserDetail{}, false, fmt.Errorf("list user sessions: %w", err)
	}
	defer rows.Close()

	sessions := make([]domain.AdminUserSession, 0)
	for rows.Next() {
		var sess domain.AdminUserSession
		var lastUsedAt, revokedAt sql.NullTime
		if err := rows.Scan(
			&sess.ID, &sess.CreatedAt, &lastUsedAt, &sess.ExpiresAt, &revokedAt,
			&sess.IPAddress, &sess.UserAgent, &sess.Active,
		); err != nil {
			return domain.AdminUserDetail{}, false, fmt.Errorf("scan user session: %w", err)
		}
		if lastUsedAt.Valid {
			t := lastUsedAt.Time
			sess.LastUsedAt = &t
		}
		if revokedAt.Valid {
			t := revokedAt.Time
			sess.RevokedAt = &t
		}
		sessions = append(sessions, sess)
	}
	if err := rows.Err(); err != nil {
		return domain.AdminUserDetail{}, false, err
	}

	return domain.AdminUserDetail{
		User:     user,
		Sessions: sessions,
	}, true, nil
}

func (p *Postgres) UpdateAdminUserRole(ctx context.Context, targetID int64, newRole, reason string, actor domain.User) (domain.AdminUserItem, error) {
	if !isValidUserRole(newRole) {
		return domain.AdminUserItem{}, fmt.Errorf("%w: invalid role", domain.ErrInvalidInput)
	}
	if targetID == actor.ID {
		return domain.AdminUserItem{}, domain.ErrSelfActionForbidden
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminUserItem{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var currentRole string
	if err := tx.QueryRow(ctx, `SELECT role FROM users WHERE id = $1 FOR UPDATE`, targetID).Scan(&currentRole); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminUserItem{}, domain.ErrNotFound
		}
		return domain.AdminUserItem{}, err
	}
	if !canActorManageUserRole(actor.Role, currentRole) || !canActorAssignRole(actor.Role, newRole) {
		return domain.AdminUserItem{}, domain.ErrPrivilegeEscalationDenied
	}

	if _, err := tx.Exec(ctx, `UPDATE users SET role = $2 WHERE id = $1`, targetID, newRole); err != nil {
		return domain.AdminUserItem{}, fmt.Errorf("update user role: %w", err)
	}

	changesJSON, _ := json.Marshal(map[string]any{"role": map[string]any{"from": currentRole, "to": newRole}})
	metaJSON, _ := json.Marshal(map[string]any{"reason": strings.TrimSpace(reason)})
	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, user_agent, request_id, changes, metadata)
		VALUES ($1, $2, 'user.role_updated', 'user', $3, NULLIF($4, '')::inet, NULLIF($5, ''), NULLIF($6, ''), $7::jsonb, $8::jsonb)`,
		actor.ID, actor.Role, strconv.FormatInt(targetID, 10), reqMeta.IPAddress, reqMeta.UserAgent, reqMeta.RequestID, string(changesJSON), string(metaJSON)); err != nil {
		return domain.AdminUserItem{}, fmt.Errorf("audit user role: %w", err)
	}

	user, err := scanAdminUserItem(tx.QueryRow(ctx, adminUserSelectSQL+` WHERE u.id = $1`, targetID))
	if err != nil {
		return domain.AdminUserItem{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.AdminUserItem{}, err
	}
	return user, nil
}

func (p *Postgres) BanAdminUser(ctx context.Context, targetID int64, reason string, actor domain.User) (domain.AdminBanUserResult, error) {
	if targetID == actor.ID {
		return domain.AdminBanUserResult{}, domain.ErrSelfActionForbidden
	}
	reason = strings.TrimSpace(reason)
	if reason == "" || len([]rune(reason)) > 500 {
		return domain.AdminBanUserResult{}, fmt.Errorf("%w: ban reason is required", domain.ErrInvalidInput)
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminBanUserResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var currentRole, currentStatus string
	if err := tx.QueryRow(ctx, `SELECT role, status FROM users WHERE id = $1 FOR UPDATE`, targetID).Scan(&currentRole, &currentStatus); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminBanUserResult{}, domain.ErrNotFound
		}
		return domain.AdminBanUserResult{}, err
	}
	if !canActorManageUserRole(actor.Role, currentRole) {
		return domain.AdminBanUserResult{}, domain.ErrPrivilegeEscalationDenied
	}

	if _, err := tx.Exec(ctx, `
		UPDATE users
		SET status = 'banned', banned_at = now(), banned_by = $2, ban_reason = $3
		WHERE id = $1`, targetID, actor.ID, reason); err != nil {
		return domain.AdminBanUserResult{}, fmt.Errorf("ban user: %w", err)
	}

	tag, err := tx.Exec(ctx, `
		UPDATE sessions
		SET revoked_at = now()
		WHERE user_id = $1 AND revoked_at IS NULL`, targetID)
	if err != nil {
		return domain.AdminBanUserResult{}, fmt.Errorf("revoke banned user sessions: %w", err)
	}
	revoked := int(tag.RowsAffected())

	changesJSON, _ := json.Marshal(map[string]any{"status": map[string]any{"from": currentStatus, "to": "banned"}})
	metaJSON, _ := json.Marshal(map[string]any{"reason": reason, "revokedSessions": revoked})
	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, user_agent, request_id, changes, metadata)
		VALUES ($1, $2, 'user.banned', 'user', $3, NULLIF($4, '')::inet, NULLIF($5, ''), NULLIF($6, ''), $7::jsonb, $8::jsonb)`,
		actor.ID, actor.Role, strconv.FormatInt(targetID, 10), reqMeta.IPAddress, reqMeta.UserAgent, reqMeta.RequestID, string(changesJSON), string(metaJSON)); err != nil {
		return domain.AdminBanUserResult{}, fmt.Errorf("audit user ban: %w", err)
	}

	user, err := scanAdminUserItem(tx.QueryRow(ctx, adminUserSelectSQL+` WHERE u.id = $1`, targetID))
	if err != nil {
		return domain.AdminBanUserResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.AdminBanUserResult{}, err
	}
	return domain.AdminBanUserResult{User: user, RevokedSessions: revoked}, nil
}

func (p *Postgres) UnbanAdminUser(ctx context.Context, targetID int64, reason string, actor domain.User) (domain.AdminUserItem, error) {
	if targetID == actor.ID {
		return domain.AdminUserItem{}, domain.ErrSelfActionForbidden
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminUserItem{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var currentRole, currentStatus string
	if err := tx.QueryRow(ctx, `SELECT role, status FROM users WHERE id = $1 FOR UPDATE`, targetID).Scan(&currentRole, &currentStatus); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminUserItem{}, domain.ErrNotFound
		}
		return domain.AdminUserItem{}, err
	}
	if !canActorManageUserRole(actor.Role, currentRole) {
		return domain.AdminUserItem{}, domain.ErrPrivilegeEscalationDenied
	}

	if _, err := tx.Exec(ctx, `
		UPDATE users
		SET status = 'active', banned_at = NULL, banned_by = NULL, ban_reason = NULL
		WHERE id = $1`, targetID); err != nil {
		return domain.AdminUserItem{}, fmt.Errorf("unban user: %w", err)
	}

	changesJSON, _ := json.Marshal(map[string]any{"status": map[string]any{"from": currentStatus, "to": "active"}})
	metaJSON, _ := json.Marshal(map[string]any{"reason": strings.TrimSpace(reason)})
	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, user_agent, request_id, changes, metadata)
		VALUES ($1, $2, 'user.unbanned', 'user', $3, NULLIF($4, '')::inet, NULLIF($5, ''), NULLIF($6, ''), $7::jsonb, $8::jsonb)`,
		actor.ID, actor.Role, strconv.FormatInt(targetID, 10), reqMeta.IPAddress, reqMeta.UserAgent, reqMeta.RequestID, string(changesJSON), string(metaJSON)); err != nil {
		return domain.AdminUserItem{}, fmt.Errorf("audit user unban: %w", err)
	}

	user, err := scanAdminUserItem(tx.QueryRow(ctx, adminUserSelectSQL+` WHERE u.id = $1`, targetID))
	if err != nil {
		return domain.AdminUserItem{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.AdminUserItem{}, err
	}
	return user, nil
}

func (p *Postgres) RevokeAdminUserSessions(ctx context.Context, targetID int64, reason string, actor domain.User) (int, error) {
	if targetID == actor.ID {
		return 0, domain.ErrSelfActionForbidden
	}

	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var currentRole string
	if err := tx.QueryRow(ctx, `SELECT role FROM users WHERE id = $1 FOR UPDATE`, targetID).Scan(&currentRole); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, domain.ErrNotFound
		}
		return 0, err
	}
	if !canActorManageUserRole(actor.Role, currentRole) {
		return 0, domain.ErrPrivilegeEscalationDenied
	}

	tag, err := tx.Exec(ctx, `
		UPDATE sessions
		SET revoked_at = now()
		WHERE user_id = $1 AND revoked_at IS NULL`, targetID)
	if err != nil {
		return 0, fmt.Errorf("revoke user sessions: %w", err)
	}
	revoked := int(tag.RowsAffected())

	metaJSON, _ := json.Marshal(map[string]any{"reason": strings.TrimSpace(reason), "revokedCount": revoked})
	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, user_agent, request_id, metadata)
		VALUES ($1, $2, 'user.sessions_revoked', 'user', $3, NULLIF($4, '')::inet, NULLIF($5, ''), NULLIF($6, ''), $7::jsonb)`,
		actor.ID, actor.Role, strconv.FormatInt(targetID, 10), reqMeta.IPAddress, reqMeta.UserAgent, reqMeta.RequestID, string(metaJSON)); err != nil {
		return 0, fmt.Errorf("audit revoke sessions: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return revoked, nil
}

const adminFeedbackSelectSQL = `
	SELECT f.id, f.user_id, COALESCE(f.email, ''), COALESCE(u.email, ''),
	       f.category, f.body, f.status, f.target_type,
	       f.story_id, COALESCE(s.slug, ''), COALESCE(s.title, ''),
	       f.chapter_id, COALESCE(ch.slug, ''), f.audio_track_id,
	       f.report_type, f.priority,
	       f.assigned_to, COALESCE(au.email, ''),
	       f.resolved_by, COALESCE(ru.email, ''),
	       COALESCE(f.resolution_note, ''), f.version,
	       f.created_at, f.updated_at, f.resolved_at, f.closed_at
	FROM feedback f
	LEFT JOIN users u ON u.id = f.user_id
	LEFT JOIN stories s ON s.id = f.story_id
	LEFT JOIN chapters ch ON ch.id = f.chapter_id
	LEFT JOIN users au ON au.id = f.assigned_to
	LEFT JOIN users ru ON ru.id = f.resolved_by`

func scanAdminFeedbackItem(scanner interface{ Scan(...any) error }) (domain.AdminFeedbackItem, error) {
	var item domain.AdminFeedbackItem
	var userID, storyID, chapterID, audioTrackID, assignedTo, resolvedBy sql.NullInt64
	var resolvedAt, closedAt sql.NullTime
	if err := scanner.Scan(
		&item.ID, &userID, &item.Email, &item.UserEmail,
		&item.Category, &item.Body, &item.Status, &item.TargetType,
		&storyID, &item.StorySlug, &item.StoryTitle,
		&chapterID, &item.ChapterSlug, &audioTrackID,
		&item.ReportType, &item.Priority,
		&assignedTo, &item.AssignedToEmail,
		&resolvedBy, &item.ResolvedByEmail,
		&item.ResolutionNote, &item.Version,
		&item.CreatedAt, &item.UpdatedAt, &resolvedAt, &closedAt,
	); err != nil {
		return domain.AdminFeedbackItem{}, err
	}
	item.Status = domain.NormalizeFeedbackStatus(item.Status)
	if userID.Valid {
		v := userID.Int64
		item.UserID = &v
	}
	if storyID.Valid {
		v := storyID.Int64
		item.StoryID = &v
	}
	if chapterID.Valid {
		v := chapterID.Int64
		item.ChapterID = &v
	}
	if audioTrackID.Valid {
		v := audioTrackID.Int64
		item.AudioTrackID = &v
	}
	if assignedTo.Valid {
		v := assignedTo.Int64
		item.AssignedTo = &v
	}
	if resolvedBy.Valid {
		v := resolvedBy.Int64
		item.ResolvedBy = &v
	}
	if resolvedAt.Valid {
		t := resolvedAt.Time
		item.ResolvedAt = &t
	}
	if closedAt.Valid {
		t := closedAt.Time
		item.ClosedAt = &t
	}
	return item, nil
}

func (p *Postgres) ListAdminFeedback(ctx context.Context, filter domain.AdminFeedbackFilter) (domain.AdminFeedbackList, error) {
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 20
	}
	offset := (page - 1) * limit

	whereClauses := []string{"1=1"}
	args := make([]any, 0)
	argIdx := 1

	if st := strings.TrimSpace(filter.Status); st != "" {
		switch st {
		case "new", "open":
			whereClauses = append(whereClauses, "f.status IN ('new', 'open')")
		case "fixed", "resolved":
			whereClauses = append(whereClauses, "f.status IN ('fixed', 'resolved')")
		default:
			whereClauses = append(whereClauses, fmt.Sprintf("f.status = $%d", argIdx))
			args = append(args, st)
			argIdx++
		}
	}
	if cat := strings.TrimSpace(filter.Category); cat != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("f.category = $%d", argIdx))
		args = append(args, cat)
		argIdx++
	}
	if rt := strings.TrimSpace(filter.ReportType); rt != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("f.report_type = $%d", argIdx))
		args = append(args, rt)
		argIdx++
	}
	if pr := strings.TrimSpace(filter.Priority); pr != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("f.priority = $%d", argIdx))
		args = append(args, pr)
		argIdx++
	}
	if q := strings.TrimSpace(filter.Query); q != "" {
		whereClauses = append(whereClauses, fmt.Sprintf(`(
			f.body ILIKE $%d OR COALESCE(f.email, '') ILIKE $%d OR COALESCE(u.email, '') ILIKE $%d
			OR COALESCE(f.resolution_note, '') ILIKE $%d OR COALESCE(s.title, '') ILIKE $%d OR COALESCE(s.slug, '') ILIKE $%d
		)`, argIdx, argIdx, argIdx, argIdx, argIdx, argIdx))
		args = append(args, "%"+q+"%")
		argIdx++
	}
	whereSQL := strings.Join(whereClauses, " AND ")

	var total int
	if err := p.pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT COUNT(*)
		FROM feedback f
		LEFT JOIN users u ON u.id = f.user_id
		LEFT JOIN stories s ON s.id = f.story_id
		WHERE %s`, whereSQL), args...).Scan(&total); err != nil {
		return domain.AdminFeedbackList{}, fmt.Errorf("count feedback: %w", err)
	}

	query := fmt.Sprintf(`%s WHERE %s ORDER BY f.created_at DESC, f.id DESC LIMIT $%d OFFSET $%d`, adminFeedbackSelectSQL, whereSQL, argIdx, argIdx+1)
	rows, err := p.pool.Query(ctx, query, append(args, limit, offset)...)
	if err != nil {
		return domain.AdminFeedbackList{}, fmt.Errorf("list feedback: %w", err)
	}
	defer rows.Close()

	items := make([]domain.AdminFeedbackItem, 0)
	for rows.Next() {
		item, scanErr := scanAdminFeedbackItem(rows)
		if scanErr != nil {
			return domain.AdminFeedbackList{}, fmt.Errorf("scan feedback: %w", scanErr)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return domain.AdminFeedbackList{}, err
	}

	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}
	return domain.AdminFeedbackList{
		Items:      items,
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (p *Postgres) GetAdminFeedback(ctx context.Context, id int64) (domain.AdminFeedbackItem, bool, error) {
	item, err := scanAdminFeedbackItem(p.pool.QueryRow(ctx, adminFeedbackSelectSQL+` WHERE f.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.AdminFeedbackItem{}, false, nil
	}
	if err != nil {
		return domain.AdminFeedbackItem{}, false, fmt.Errorf("get feedback: %w", err)
	}
	return item, true, nil
}

func (p *Postgres) UpdateAdminFeedback(ctx context.Context, id int64, input domain.AdminFeedbackUpdateInput, actor domain.User) (domain.AdminFeedbackItem, error) {
	tx, err := p.pool.Begin(ctx)
	if err != nil {
		return domain.AdminFeedbackItem{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var curStatus, curPriority string
	var curAssignedTo sql.NullInt64
	var curResolutionNote sql.NullString
	var curResolvedAt, curClosedAt sql.NullTime
	var curResolvedBy sql.NullInt64
	if err := tx.QueryRow(ctx, `
		SELECT status, priority, assigned_to, resolution_note, resolved_at, resolved_by, closed_at
		FROM feedback WHERE id = $1 FOR UPDATE`, id).Scan(
		&curStatus, &curPriority, &curAssignedTo, &curResolutionNote, &curResolvedAt, &curResolvedBy, &curClosedAt,
	); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.AdminFeedbackItem{}, domain.ErrNotFound
		}
		return domain.AdminFeedbackItem{}, err
	}

	newStatus := curStatus
	newPriority := curPriority
	newAssignedTo := curAssignedTo
	newNote := curResolutionNote
	newResolvedAt := curResolvedAt
	newResolvedBy := curResolvedBy
	newClosedAt := curClosedAt
	changes := map[string]any{}

	if input.Status != nil {
		st := strings.TrimSpace(*input.Status)
		if !isValidFeedbackStatus(st) {
			return domain.AdminFeedbackItem{}, fmt.Errorf("%w: invalid feedback status", domain.ErrInvalidInput)
		}
		if st == "fixed" || st == "closed" {
			if input.ResolutionNote == nil || strings.TrimSpace(*input.ResolutionNote) == "" {
				return domain.AdminFeedbackItem{}, fmt.Errorf("%w: resolutionNote required", domain.ErrInvalidInput)
			}
			now := time.Now().UTC()
			newResolvedAt = sql.NullTime{Time: now, Valid: true}
			newResolvedBy = sql.NullInt64{Int64: actor.ID, Valid: true}
			if st == "closed" {
				newClosedAt = sql.NullTime{Time: now, Valid: true}
			}
		}
		changes["status"] = map[string]any{"from": domain.NormalizeFeedbackStatus(curStatus), "to": st}
		newStatus = st
	}
	if input.Priority != nil {
		pr := strings.TrimSpace(*input.Priority)
		if !isValidFeedbackPriority(pr) {
			return domain.AdminFeedbackItem{}, fmt.Errorf("%w: invalid feedback priority", domain.ErrInvalidInput)
		}
		changes["priority"] = map[string]any{"from": curPriority, "to": pr}
		newPriority = pr
	}
	if input.ClearAssignee {
		newAssignedTo = sql.NullInt64{}
		changes["assignedTo"] = nil
	} else if input.AssignedTo != nil {
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE id = $1)`, *input.AssignedTo).Scan(&exists); err != nil {
			return domain.AdminFeedbackItem{}, err
		}
		if !exists {
			return domain.AdminFeedbackItem{}, domain.ErrInvalidAssignee
		}
		newAssignedTo = sql.NullInt64{Int64: *input.AssignedTo, Valid: true}
		changes["assignedTo"] = *input.AssignedTo
	}
	if input.ResolutionNote != nil {
		trimmed := strings.TrimSpace(*input.ResolutionNote)
		newNote = sql.NullString{String: trimmed, Valid: trimmed != ""}
		changes["resolutionNote"] = trimmed
	}

	if _, err := tx.Exec(ctx, `
		UPDATE feedback
		SET status = $2, priority = $3, assigned_to = $4, resolution_note = $5,
		    resolved_at = $6, resolved_by = $7, closed_at = $8,
		    updated_at = now(), version = version + 1
		WHERE id = $1`,
		id, newStatus, newPriority, newAssignedTo, newNote, newResolvedAt, newResolvedBy, newClosedAt,
	); err != nil {
		return domain.AdminFeedbackItem{}, fmt.Errorf("update feedback: %w", err)
	}

	changesJSON, _ := json.Marshal(changes)
	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, user_agent, request_id, changes)
		VALUES ($1, $2, 'feedback.updated', 'feedback', $3, NULLIF($4, '')::inet, NULLIF($5, ''), NULLIF($6, ''), $7::jsonb)`,
		actor.ID, actor.Role, strconv.FormatInt(id, 10), reqMeta.IPAddress, reqMeta.UserAgent, reqMeta.RequestID, string(changesJSON)); err != nil {
		return domain.AdminFeedbackItem{}, fmt.Errorf("audit feedback update: %w", err)
	}

	item, err := scanAdminFeedbackItem(tx.QueryRow(ctx, adminFeedbackSelectSQL+` WHERE f.id = $1`, id))
	if err != nil {
		return domain.AdminFeedbackItem{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return domain.AdminFeedbackItem{}, err
	}
	return item, nil
}

func (p *Postgres) ListAdminAuditLogs(ctx context.Context, filter domain.AdminAuditLogFilter) (domain.AdminAuditLogList, error) {
	page := filter.Page
	if page < 1 {
		page = 1
	}
	limit := filter.Limit
	if limit < 1 || limit > 100 {
		limit = 25
	}
	offset := (page - 1) * limit

	whereClauses := []string{"1=1"}
	args := make([]any, 0)
	argIdx := 1
	if action := strings.TrimSpace(filter.Action); action != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("al.action = $%d", argIdx))
		args = append(args, action)
		argIdx++
	}
	if rt := strings.TrimSpace(filter.ResourceType); rt != "" {
		whereClauses = append(whereClauses, fmt.Sprintf("al.resource_type = $%d", argIdx))
		args = append(args, rt)
		argIdx++
	}
	if filter.ActorID != nil {
		whereClauses = append(whereClauses, fmt.Sprintf("al.actor_user_id = $%d", argIdx))
		args = append(args, *filter.ActorID)
		argIdx++
	}
	if filter.From != nil {
		whereClauses = append(whereClauses, fmt.Sprintf("al.created_at >= $%d", argIdx))
		args = append(args, *filter.From)
		argIdx++
	}
	if filter.To != nil {
		whereClauses = append(whereClauses, fmt.Sprintf("al.created_at <= $%d", argIdx))
		args = append(args, *filter.To)
		argIdx++
	}
	if q := strings.TrimSpace(filter.Query); q != "" {
		whereClauses = append(whereClauses, fmt.Sprintf(`(
			al.action ILIKE $%d OR al.resource_type ILIKE $%d OR al.resource_id ILIKE $%d
			OR COALESCE(u.email, '') ILIKE $%d
		)`, argIdx, argIdx, argIdx, argIdx))
		args = append(args, "%"+q+"%")
		argIdx++
	}
	whereSQL := strings.Join(whereClauses, " AND ")

	var total int
	if err := p.pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT COUNT(*)
		FROM audit_logs al
		LEFT JOIN users u ON u.id = al.actor_user_id
		WHERE %s`, whereSQL), args...).Scan(&total); err != nil {
		return domain.AdminAuditLogList{}, fmt.Errorf("count audit logs: %w", err)
	}

	query := fmt.Sprintf(`
		SELECT al.id, al.actor_user_id, COALESCE(u.email, ''), COALESCE(al.actor_role, ''),
		       al.action, al.resource_type, al.resource_id, COALESCE(al.request_id, ''),
		       COALESCE(host(al.ip_address), ''), COALESCE(al.user_agent, ''),
		       al.changes, al.metadata, al.created_at
		FROM audit_logs al
		LEFT JOIN users u ON u.id = al.actor_user_id
		WHERE %s
		ORDER BY al.created_at DESC, al.id DESC
		LIMIT $%d OFFSET $%d`, whereSQL, argIdx, argIdx+1)

	rows, err := p.pool.Query(ctx, query, append(args, limit, offset)...)
	if err != nil {
		return domain.AdminAuditLogList{}, fmt.Errorf("list audit logs: %w", err)
	}
	defer rows.Close()

	items := make([]domain.AdminAuditLogItem, 0)
	for rows.Next() {
		var item domain.AdminAuditLogItem
		var actorID sql.NullInt64
		var changesRaw, metadataRaw []byte
		if err := rows.Scan(
			&item.ID, &actorID, &item.ActorEmail, &item.ActorRole,
			&item.Action, &item.ResourceType, &item.ResourceID, &item.RequestID,
			&item.IPAddress, &item.UserAgent, &changesRaw, &metadataRaw, &item.CreatedAt,
		); err != nil {
			return domain.AdminAuditLogList{}, fmt.Errorf("scan audit log: %w", err)
		}
		if actorID.Valid {
			v := actorID.Int64
			item.ActorUserID = &v
		}
		var changesMap map[string]any
		if len(changesRaw) > 0 {
			_ = json.Unmarshal(changesRaw, &changesMap)
		}
		var metaMap map[string]any
		if len(metadataRaw) > 0 {
			_ = json.Unmarshal(metadataRaw, &metaMap)
		}
		item.Changes = domain.RedactAuditMap(changesMap)
		item.Metadata = domain.RedactAuditMap(metaMap)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return domain.AdminAuditLogList{}, err
	}

	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages == 0 && total == 0 {
		totalPages = 1
	}
	return domain.AdminAuditLogList{
		Items:      items,
		Total:      total,
		Page:       page,
		Limit:      limit,
		TotalPages: totalPages,
	}, nil
}

func (p *Postgres) RecordAdminAuditLog(ctx context.Context, actorID *int64, actorRole, action, resourceType, resourceID string, metadata map[string]any) error {
	metaJSON := []byte("{}")
	if metadata != nil {
		if encoded, err := json.Marshal(metadata); err == nil {
			metaJSON = encoded
		}
	}
	reqMeta := domain.AuditRequestMetaFromContext(ctx)
	_, err := p.pool.Exec(ctx, `
		INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, ip_address, user_agent, request_id, metadata)
		VALUES ($1, NULLIF($2, ''), $3, $4, $5, NULLIF($6, '')::inet, NULLIF($7, ''), NULLIF($8, ''), $9::jsonb)`,
		nullActor(actorID), actorRole, action, resourceType, resourceID, reqMeta.IPAddress, reqMeta.UserAgent, reqMeta.RequestID, string(metaJSON))
	return err
}

func (p *Postgres) RecordStoryView(ctx context.Context, storySlug, chapterSlug string) error {
	viewDate := time.Now().UTC().Format("2006-01-02")
	var storyID int64
	if chapterSlug == "" {
		err := p.pool.QueryRow(ctx, `
			SELECT id FROM stories
			WHERE slug = $1 AND visibility = 'public' AND deleted_at IS NULL`, storySlug).Scan(&storyID)
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("resolve story for view: %w", err)
		}
		if _, err := p.pool.Exec(ctx, `
			INSERT INTO story_view_daily (view_date, story_id, chapter_id, view_count, unique_reader_count, created_at, updated_at)
			VALUES ($1::date, $2, NULL, 1, 0, now(), now())
			ON CONFLICT (view_date, story_id) WHERE chapter_id IS NULL
			DO UPDATE SET view_count = story_view_daily.view_count + 1, updated_at = now()`,
			viewDate, storyID); err != nil {
			return fmt.Errorf("upsert story view: %w", err)
		}
	} else {
		var chapterID int64
		err := p.pool.QueryRow(ctx, `
			SELECT s.id, c.id
			FROM stories s
			JOIN chapters c ON c.story_id = s.id
			WHERE s.slug = $1 AND c.slug = $2
			  AND s.visibility = 'public' AND s.deleted_at IS NULL
			  AND c.visibility = 'public' AND c.deleted_at IS NULL`, storySlug, chapterSlug).Scan(&storyID, &chapterID)
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("resolve chapter for view: %w", err)
		}
		if _, err := p.pool.Exec(ctx, `
			INSERT INTO story_view_daily (view_date, story_id, chapter_id, view_count, unique_reader_count, created_at, updated_at)
			VALUES ($1::date, $2, $3, 1, 0, now(), now())
			ON CONFLICT (view_date, story_id, chapter_id) WHERE chapter_id IS NOT NULL
			DO UPDATE SET view_count = story_view_daily.view_count + 1, updated_at = now()`,
			viewDate, storyID, chapterID); err != nil {
			return fmt.Errorf("upsert chapter view: %w", err)
		}
	}
	if _, err := p.pool.Exec(ctx, `UPDATE stories SET view_count = view_count + 1 WHERE id = $1`, storyID); err != nil {
		return fmt.Errorf("increment story view_count: %w", err)
	}
	return nil
}

func (p *Postgres) GetAdminAnalyticsOverview(ctx context.Context, days int) (domain.AdminAnalyticsOverview, error) {
	if days < 1 || days > 366 {
		days = 14
	}
	now := time.Now().UTC()
	toDate := now.Format("2006-01-02")
	fromDate := now.AddDate(0, 0, -(days - 1)).Format("2006-01-02")

	dailyViews := make([]domain.AdminDailyViewPoint, 0)
	dvRows, err := p.pool.Query(ctx, `
		SELECT to_char(view_date, 'YYYY-MM-DD'),
		       COALESCE(SUM(view_count), 0)::bigint,
		       COALESCE(SUM(unique_reader_count), 0)::bigint
		FROM story_view_daily
		WHERE view_date BETWEEN $1::date AND $2::date
		GROUP BY view_date
		ORDER BY view_date ASC`, fromDate, toDate)
	if err != nil {
		return domain.AdminAnalyticsOverview{}, fmt.Errorf("query daily views: %w", err)
	}
	defer dvRows.Close()
	for dvRows.Next() {
		var pt domain.AdminDailyViewPoint
		if err := dvRows.Scan(&pt.Date, &pt.Views, &pt.UniqueReaders); err != nil {
			return domain.AdminAnalyticsOverview{}, err
		}
		dailyViews = append(dailyViews, pt)
	}
	if err := dvRows.Err(); err != nil {
		return domain.AdminAnalyticsOverview{}, err
	}

	topStories := make([]domain.AdminTopStoryStat, 0)
	topRows, err := p.pool.Query(ctx, `
		SELECT s.id, s.slug, s.title, COALESCE(a.name, '') AS author,
		       s.status, s.visibility,
		       COALESCE(SUM(svd.view_count), 0)::bigint AS period_views,
		       s.view_count,
		       (SELECT COUNT(*)::bigint FROM chapters c WHERE c.story_id = s.id AND c.deleted_at IS NULL) AS total_chapters,
		       COALESCE(s.rating_average::double precision, 0) AS rating_average,
		       s.has_audio
		FROM stories s
		LEFT JOIN authors a ON a.id = s.author_id
		LEFT JOIN story_view_daily svd
		       ON svd.story_id = s.id AND svd.view_date BETWEEN $1::date AND $2::date
		WHERE s.deleted_at IS NULL
		GROUP BY s.id, s.slug, s.title, a.name, s.status, s.visibility, s.view_count, s.rating_average, s.has_audio
		ORDER BY period_views DESC, s.view_count DESC, s.id ASC
		LIMIT 10`, fromDate, toDate)
	if err != nil {
		return domain.AdminAnalyticsOverview{}, fmt.Errorf("query top stories: %w", err)
	}
	defer topRows.Close()
	for topRows.Next() {
		var id int64
		var item domain.AdminTopStoryStat
		if err := topRows.Scan(
			&id, &item.Slug, &item.Title, &item.Author,
			&item.Status, &item.Visibility,
			&item.PeriodViews, &item.TotalViews,
			&item.TotalChapters, &item.RatingAverage, &item.HasAudio,
		); err != nil {
			return domain.AdminAnalyticsOverview{}, err
		}
		item.ID = strconv.FormatInt(id, 10)
		item.ViewCount = item.TotalViews
		topStories = append(topStories, item)
	}
	if err := topRows.Err(); err != nil {
		return domain.AdminAnalyticsOverview{}, err
	}

	genreBreakdown := make([]domain.AdminGenreBreakdownItem, 0)
	gRows, err := p.pool.Query(ctx, `
		SELECT g.slug, g.name, COUNT(s.id)::bigint AS story_count
		FROM genres g
		LEFT JOIN story_genres sg ON sg.genre_id = g.id
		LEFT JOIN stories s ON s.id = sg.story_id AND s.deleted_at IS NULL
		WHERE g.deleted_at IS NULL
		GROUP BY g.id, g.slug, g.name
		ORDER BY story_count DESC, g.name ASC`)
	if err != nil {
		return domain.AdminAnalyticsOverview{}, fmt.Errorf("query genre breakdown: %w", err)
	}
	defer gRows.Close()
	for gRows.Next() {
		var item domain.AdminGenreBreakdownItem
		if err := gRows.Scan(&item.Slug, &item.Name, &item.StoryCount); err != nil {
			return domain.AdminAnalyticsOverview{}, err
		}
		genreBreakdown = append(genreBreakdown, item)
	}
	if err := gRows.Err(); err != nil {
		return domain.AdminAnalyticsOverview{}, err
	}

	statusBreakdown := make([]domain.AdminStatusBreakdownItem, 0)
	sRows, err := p.pool.Query(ctx, `
		SELECT status, COUNT(*)::bigint
		FROM stories
		WHERE deleted_at IS NULL
		GROUP BY status
		ORDER BY status ASC`)
	if err != nil {
		return domain.AdminAnalyticsOverview{}, fmt.Errorf("query status breakdown: %w", err)
	}
	defer sRows.Close()
	for sRows.Next() {
		var item domain.AdminStatusBreakdownItem
		if err := sRows.Scan(&item.Status, &item.Count); err != nil {
			return domain.AdminAnalyticsOverview{}, err
		}
		statusBreakdown = append(statusBreakdown, item)
	}
	if err := sRows.Err(); err != nil {
		return domain.AdminAnalyticsOverview{}, err
	}

	visBreakdown := make([]domain.AdminVisibilityBreakdownItem, 0)
	vRows, err := p.pool.Query(ctx, `
		SELECT visibility, COUNT(*)::bigint
		FROM stories
		WHERE deleted_at IS NULL
		GROUP BY visibility
		ORDER BY visibility ASC`)
	if err != nil {
		return domain.AdminAnalyticsOverview{}, fmt.Errorf("query visibility breakdown: %w", err)
	}
	defer vRows.Close()
	for vRows.Next() {
		var item domain.AdminVisibilityBreakdownItem
		if err := vRows.Scan(&item.Visibility, &item.Count); err != nil {
			return domain.AdminAnalyticsOverview{}, err
		}
		visBreakdown = append(visBreakdown, item)
	}
	if err := vRows.Err(); err != nil {
		return domain.AdminAnalyticsOverview{}, err
	}

	// Postgres ping + pool stat
	pingCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	pingStart := time.Now()
	pingErr := p.pool.Ping(pingCtx)
	latencyMs := time.Since(pingStart).Milliseconds()
	stat := p.pool.Stat()
	pgHealth := domain.AdminPostgresHealth{
		Status:        "healthy",
		Mode:          "postgres",
		LatencyMs:     latencyMs,
		TotalConns:    stat.TotalConns(),
		IdleConns:     stat.IdleConns(),
		AcquiredConns: stat.AcquiredConns(),
		MaxConns:      stat.MaxConns(),
	}
	if pingErr != nil {
		pgHealth.Status = "degraded"
		pgHealth.Error = "database ping failed"
	}

	var dueChapters, scheduledChapters int64
	_ = p.pool.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM chapters c
		JOIN stories s ON s.id = c.story_id
		WHERE c.visibility = 'draft' AND c.deleted_at IS NULL AND s.deleted_at IS NULL
		  AND c.scheduled_publish_at IS NOT NULL AND c.scheduled_publish_at <= now()`).Scan(&dueChapters)
	_ = p.pool.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM chapters c
		JOIN stories s ON s.id = c.story_id
		WHERE c.visibility = 'draft' AND c.deleted_at IS NULL AND s.deleted_at IS NULL
		  AND c.scheduled_publish_at IS NOT NULL`).Scan(&scheduledChapters)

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
			Postgres:  pgHealth,
			Scheduler: domain.AdminSchedulerHealth{
				Status:            schedStatus,
				DueChapters:       dueChapters,
				ScheduledDueCount: dueChapters,
				ScheduledChapters: scheduledChapters,
			},
		},
	}, nil
}

func (p *Postgres) GetAdminSEOOps(ctx context.Context) (domain.AdminSEOOpsSnapshot, error) {
	var publicStories, publicChapters, activeGenres, activeTags, dueCount int64
	if err := p.pool.QueryRow(ctx, `SELECT COUNT(*) FROM stories WHERE visibility = 'public' AND deleted_at IS NULL`).Scan(&publicStories); err != nil {
		return domain.AdminSEOOpsSnapshot{}, fmt.Errorf("count public stories: %w", err)
	}
	if err := p.pool.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM chapters c
		JOIN stories s ON s.id = c.story_id
		WHERE s.visibility = 'public' AND s.deleted_at IS NULL
		  AND c.visibility = 'public' AND c.deleted_at IS NULL`).Scan(&publicChapters); err != nil {
		return domain.AdminSEOOpsSnapshot{}, fmt.Errorf("count public chapters: %w", err)
	}
	if err := p.pool.QueryRow(ctx, `SELECT COUNT(*) FROM genres WHERE deleted_at IS NULL`).Scan(&activeGenres); err != nil {
		return domain.AdminSEOOpsSnapshot{}, fmt.Errorf("count active genres: %w", err)
	}
	if err := p.pool.QueryRow(ctx, `SELECT COUNT(*) FROM tags WHERE deleted_at IS NULL`).Scan(&activeTags); err != nil {
		return domain.AdminSEOOpsSnapshot{}, fmt.Errorf("count active tags: %w", err)
	}
	if err := p.pool.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM chapters c
		JOIN stories s ON s.id = c.story_id
		WHERE c.visibility = 'draft' AND c.deleted_at IS NULL AND s.deleted_at IS NULL
		  AND c.scheduled_publish_at IS NOT NULL AND c.scheduled_publish_at <= now()`).Scan(&dueCount); err != nil {
		return domain.AdminSEOOpsSnapshot{}, fmt.Errorf("count due scheduled chapters: %w", err)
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
		CheckedAt:            time.Now().UTC(),
	}, nil
}
