//go:build !windows

package traceroute

func runParallel(opts Options) ([]Hop, error) {
	opts.Parallel = false
	return Run(opts)
}
