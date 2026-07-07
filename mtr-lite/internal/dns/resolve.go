package dns

import (
	"net"
)

type ResolveResult struct {
	Host string
	IPs  []net.IP
}

func Resolve(host string) (*ResolveResult, error) {
	ips, err := net.LookupIP(host)
	if err != nil {
		return nil, err
	}

	return &ResolveResult{
		Host: host,
		IPs:  ips,
	}, nil
}
