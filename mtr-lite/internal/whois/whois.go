package whois

import (
	"bufio"
	"fmt"
	"net"
	"strings"
	"time"
)

type Info struct {
	ASN          string
	Organization string
	Country      string
	Block        string
	Blocks       []string
	Server       string
	Raw          string
}

func LookupIP(ip net.IP, timeout time.Duration) (Info, error) {
	return LookupIPWithServer(ip, "", timeout)
}

func LookupIPWithServer(ip net.IP, server string, timeout time.Duration) (Info, error) {
	return LookupValue(ip.String(), server, timeout)
}

func LookupValue(value string, server string, timeout time.Duration) (Info, error) {
	server = normalizeServer(server)
	value = strings.TrimSpace(value)
	if value == "" {
		return Info{}, fmt.Errorf("valor WHOIS vazio")
	}

	if server != "" {
		body, err := query(net.JoinHostPort(server, "43"), value, timeout)
		if err != nil {
			return Info{Server: server}, err
		}

		info := parseInfo(body)
		info.Server = server
		info.Raw = body
		return info, nil
	}

	referralValue := referralQueryValue(value)
	iana, err := query("whois.iana.org:43", referralValue, timeout)
	if err != nil {
		return Info{}, err
	}

	server = parseWhoisServer(iana)
	if server == "" {
		info := parseInfo(iana)
		info.Server = "whois.iana.org"
		info.Raw = iana
		if hasInfo(info) {
			return info, nil
		}
		return Info{}, fmt.Errorf("servidor WHOIS responsavel nao encontrado")
	}

	body, err := query(net.JoinHostPort(server, "43"), value, timeout)
	if err != nil && referralValue != value {
		body, err = query(net.JoinHostPort(server, "43"), referralValue, timeout)
	}
	if err != nil {
		return Info{Server: server}, err
	}

	info := parseInfo(body)
	info.Server = server
	info.Raw = body
	return info, nil
}

func referralQueryValue(value string) string {
	if ip := net.ParseIP(value); ip != nil {
		return ip.String()
	}

	if ip, _, err := net.ParseCIDR(value); err == nil {
		return ip.String()
	}

	return value
}

func normalizeServer(server string) string {
	switch strings.ToLower(strings.TrimSpace(server)) {
	case "", "auto":
		return ""
	case "arin":
		return "whois.arin.net"
	case "ripe":
		return "whois.ripe.net"
	case "apnic":
		return "whois.apnic.net"
	case "lacnic":
		return "whois.lacnic.net"
	case "afrinic":
		return "whois.afrinic.net"
	case "registro.br", "registrobr", "registro":
		return "whois.registro.br"
	default:
		return strings.TrimSpace(server)
	}
}

func query(address string, value string, timeout time.Duration) (string, error) {
	conn, err := net.DialTimeout("tcp", address, timeout)
	if err != nil {
		return "", err
	}
	defer conn.Close()

	if err := conn.SetDeadline(time.Now().Add(timeout)); err != nil {
		return "", err
	}

	if _, err := fmt.Fprintf(conn, "%s\r\n", value); err != nil {
		return "", err
	}

	var builder strings.Builder
	scanner := bufio.NewScanner(conn)
	for scanner.Scan() {
		builder.WriteString(scanner.Text())
		builder.WriteByte('\n')
	}
	if err := scanner.Err(); err != nil {
		return "", err
	}

	return builder.String(), nil
}

func parseWhoisServer(body string) string {
	for _, line := range strings.Split(body, "\n") {
		key, value, ok := splitField(line)
		if !ok {
			continue
		}

		if key == "whois" || key == "refer" {
			return value
		}
	}

	return ""
}

func parseInfo(body string) Info {
	var info Info

	for _, line := range strings.Split(body, "\n") {
		key, value, ok := splitField(line)
		if !ok || value == "" {
			continue
		}

		switch key {
		case "originas", "origin", "aut-num":
			if info.ASN == "" {
				info.ASN = value
			}
		case "orgname", "organization", "org-name", "owner", "descr", "netname", "registrar", "registrant organization", "admin organization":
			if info.Organization == "" {
				info.Organization = value
			}
		case "country":
			if info.Country == "" {
				info.Country = value
			}
		case "cidr", "netrange", "inetnum", "inet6num", "route", "route6":
			if info.Block == "" {
				info.Block = value
			}
			info.Blocks = appendUnique(info.Blocks, value)
		}
	}

	return info
}

func hasInfo(info Info) bool {
	return info.ASN != "" || info.Organization != "" || info.Country != "" || info.Block != ""
}

func appendUnique(values []string, value string) []string {
	for _, existing := range values {
		if existing == value {
			return values
		}
	}

	return append(values, value)
}

func splitField(line string) (string, string, bool) {
	line = strings.TrimSpace(line)
	if line == "" || strings.HasPrefix(line, "%") || strings.HasPrefix(line, "#") {
		return "", "", false
	}

	parts := strings.SplitN(line, ":", 2)
	if len(parts) != 2 {
		return "", "", false
	}

	key := strings.ToLower(strings.TrimSpace(parts[0]))
	value := strings.TrimSpace(parts[1])
	return key, value, true
}
