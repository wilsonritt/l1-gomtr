//go:build !windows

package traceroute

func runIPv4Native(opts Options) ([]Hop, error) {
	return runIPv4Raw(opts)
}

func runIPv6Native(opts Options) ([]Hop, error) {
	return runIPv6Raw(opts)
}
