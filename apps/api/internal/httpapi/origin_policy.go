package httpapi

import (
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
)

// OriginPolicy enforces an explicit allowlist of exact HTTP(S) origins without wildcards.
type OriginPolicy struct {
	origins map[string]struct{}
	ordered []string
}

// ParseOriginPolicy parses a comma-separated CORS_ORIGIN allowlist.
// Empty raw string produces a deny-all allowlist; non-empty strings with invalid entries fail closed.
func ParseOriginPolicy(raw string) (*OriginPolicy, error) {
	policy := &OriginPolicy{
		origins: make(map[string]struct{}),
	}
	if raw == "" {
		return policy, nil
	}
	if hasControlOrDisallowedSpace(raw, true) {
		return nil, fmt.Errorf("cors origins contain control characters")
	}
	parts := strings.Split(raw, ",")
	for _, part := range parts {
		candidate := strings.TrimSpace(part)
		canonical, err := validateOrigin(candidate)
		if err != nil {
			return nil, err
		}
		if _, exists := policy.origins[canonical]; exists {
			continue
		}
		policy.origins[canonical] = struct{}{}
		policy.ordered = append(policy.ordered, canonical)
	}
	return policy, nil
}

// Match returns the canonical origin if requestOrigin is structurally valid and exactly allowlisted.
func (p *OriginPolicy) Match(requestOrigin string) string {
	if p == nil || requestOrigin == "" {
		return ""
	}
	canonical, err := validateOrigin(requestOrigin)
	if err != nil {
		return ""
	}
	if _, ok := p.origins[canonical]; ok {
		return canonical
	}
	return ""
}

// AllowedOrigins returns a copy of configured canonical origins in insertion order.
func (p *OriginPolicy) AllowedOrigins() []string {
	if p == nil || len(p.ordered) == 0 {
		return nil
	}
	out := make([]string, len(p.ordered))
	copy(out, p.ordered)
	return out
}

// ValidateCookieDomain validates and normalizes COOKIE_DOMAIN.
// Empty string selects host-only cookies; leading single dot is normalized for consistent Set-Cookie emission.
func ValidateCookieDomain(raw string) (string, error) {
	if raw == "" {
		return "", nil
	}
	if hasControlOrDisallowedSpace(raw, false) {
		return "", fmt.Errorf("cookie domain contains whitespace or control characters")
	}
	if strings.Contains(raw, "://") || strings.ContainsAny(raw, ":/?#*@\\") {
		return "", fmt.Errorf("cookie domain %q contains disallowed scheme, port, path, or wildcard", raw)
	}
	if raw == "." || strings.Contains(raw, "..") || strings.HasSuffix(raw, ".") {
		return "", fmt.Errorf("cookie domain %q is malformed", raw)
	}
	trimmed := strings.TrimPrefix(raw, ".")
	if trimmed == "" || net.ParseIP(trimmed) != nil {
		return "", fmt.Errorf("cookie domain %q must be a valid DNS domain", raw)
	}
	if !validDNSName(trimmed) {
		return "", fmt.Errorf("cookie domain %q is not a valid hostname", raw)
	}
	return strings.ToLower(trimmed), nil
}

func validateOrigin(origin string) (string, error) {
	if origin == "" {
		return "", fmt.Errorf("origin must not be empty")
	}
	if strings.EqualFold(origin, "null") {
		return "", fmt.Errorf("origin %q is not allowed", origin)
	}
	if hasControlOrDisallowedSpace(origin, false) {
		return "", fmt.Errorf("origin %q contains whitespace or control characters", origin)
	}
	if strings.ContainsAny(origin, "*?#\\@") {
		return "", fmt.Errorf("origin %q contains disallowed characters", origin)
	}
	parsed, err := url.Parse(origin)
	if err != nil {
		return "", fmt.Errorf("invalid origin %q: %w", origin, err)
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", fmt.Errorf("origin %q must use http or https scheme", origin)
	}
	if !strings.HasPrefix(strings.ToLower(origin), scheme+"://") {
		return "", fmt.Errorf("origin %q must include :// authority separator", origin)
	}
	if parsed.User != nil {
		return "", fmt.Errorf("origin %q must not contain userinfo", origin)
	}
	if parsed.Path != "" || parsed.RawPath != "" || parsed.RawQuery != "" || parsed.ForceQuery || parsed.Fragment != "" {
		return "", fmt.Errorf("origin %q must not contain path, query, or fragment", origin)
	}
	if parsed.Host == "" || strings.HasSuffix(parsed.Host, ":") {
		return "", fmt.Errorf("origin %q has invalid host", origin)
	}

	hostname := parsed.Hostname()
	port := parsed.Port()
	if hostname == "" {
		return "", fmt.Errorf("origin %q missing hostname", origin)
	}
	if strings.HasPrefix(parsed.Host, "[") {
		if net.ParseIP(hostname) == nil {
			return "", fmt.Errorf("origin %q has invalid IPv6 host", origin)
		}
	} else {
		if strings.Contains(parsed.Host, ":") && port == "" {
			return "", fmt.Errorf("origin %q has invalid port", origin)
		}
		if net.ParseIP(hostname) == nil && !validDNSName(hostname) {
			return "", fmt.Errorf("origin %q has invalid hostname", origin)
		}
	}

	if port != "" {
		portNum, convErr := strconv.Atoi(port)
		if convErr != nil || portNum < 1 || portNum > 65535 || strconv.Itoa(portNum) != port {
			return "", fmt.Errorf("origin %q has invalid port %q", origin, port)
		}
	}

	return scheme + "://" + strings.ToLower(parsed.Host), nil
}

func validDNSName(host string) bool {
	if len(host) == 0 || len(host) > 253 || strings.HasPrefix(host, ".") || strings.HasSuffix(host, ".") {
		return false
	}
	labels := strings.Split(host, ".")
	for _, label := range labels {
		if len(label) == 0 || len(label) > 63 {
			return false
		}
		if label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for i := 0; i < len(label); i++ {
			c := label[i]
			if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-') {
				return false
			}
		}
	}
	return true
}

func hasControlOrDisallowedSpace(value string, allowSpace bool) bool {
	for i := 0; i < len(value); i++ {
		c := value[i]
		if c < 0x20 || c == 0x7f {
			return true
		}
		if !allowSpace && c == ' ' {
			return true
		}
	}
	return false
}
