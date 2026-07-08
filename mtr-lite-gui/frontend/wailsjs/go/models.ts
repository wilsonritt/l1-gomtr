export namespace app {
	
	export class WhoisInfo {
	    asn?: string;
	    organization?: string;
	    country?: string;
	    block?: string;
	    blocks?: string[];
	    server?: string;
	    raw?: string;
	
	    static createFrom(source: any = {}) {
	        return new WhoisInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.asn = source["asn"];
	        this.organization = source["organization"];
	        this.country = source["country"];
	        this.block = source["block"];
	        this.blocks = source["blocks"];
	        this.server = source["server"];
	        this.raw = source["raw"];
	    }
	}
	export class MTRSample {
	    ip?: string;
	    hostname?: string;
	    whois?: WhoisInfo;
	    round: number;
	    time?: string;
	    rtt_ms: number;
	    success: boolean;
	    error_msg?: string;
	
	    static createFrom(source: any = {}) {
	        return new MTRSample(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ip = source["ip"];
	        this.hostname = source["hostname"];
	        this.whois = this.convertValues(source["whois"], WhoisInfo);
	        this.round = source["round"];
	        this.time = source["time"];
	        this.rtt_ms = source["rtt_ms"];
	        this.success = source["success"];
	        this.error_msg = source["error_msg"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class MTRHopStats {
	    number: number;
	    ip?: string;
	    hostname?: string;
	    sent: number;
	    received: number;
	    loss: number;
	    last_rtt_ms: number;
	    best_rtt_ms: number;
	    worst_rtt_ms: number;
	    avg_rtt_ms: number;
	    jitter_ms: number;
	    rtt_ms?: number[];
	    samples?: MTRSample[];
	    whois?: WhoisInfo;
	    active: boolean;
	
	    static createFrom(source: any = {}) {
	        return new MTRHopStats(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.number = source["number"];
	        this.ip = source["ip"];
	        this.hostname = source["hostname"];
	        this.sent = source["sent"];
	        this.received = source["received"];
	        this.loss = source["loss"];
	        this.last_rtt_ms = source["last_rtt_ms"];
	        this.best_rtt_ms = source["best_rtt_ms"];
	        this.worst_rtt_ms = source["worst_rtt_ms"];
	        this.avg_rtt_ms = source["avg_rtt_ms"];
	        this.jitter_ms = source["jitter_ms"];
	        this.rtt_ms = source["rtt_ms"];
	        this.samples = this.convertValues(source["samples"], MTRSample);
	        this.whois = this.convertValues(source["whois"], WhoisInfo);
	        this.active = source["active"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class MTRRouteInfo {
	    id: number;
	    first_round: number;
	    last_round: number;
	    current: boolean;
	    hops: MTRHopStats[];
	
	    static createFrom(source: any = {}) {
	        return new MTRRouteInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.first_round = source["first_round"];
	        this.last_round = source["last_round"];
	        this.current = source["current"];
	        this.hops = this.convertValues(source["hops"], MTRHopStats);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class MTRSummary {
	    target: string;
	    ip: string;
	    hops: MTRHopStats[];
	    current_hops?: MTRHopStats[];
	    routes?: MTRRouteInfo[];
	
	    static createFrom(source: any = {}) {
	        return new MTRSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.target = source["target"];
	        this.ip = source["ip"];
	        this.hops = this.convertValues(source["hops"], MTRHopStats);
	        this.current_hops = this.convertValues(source["current_hops"], MTRHopStats);
	        this.routes = this.convertValues(source["routes"], MTRRouteInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PingLine {
	    seq: number;
	    ip: string;
	    rtt_ms: number;
	    success: boolean;
	    error_msg?: string;
	
	    static createFrom(source: any = {}) {
	        return new PingLine(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.seq = source["seq"];
	        this.ip = source["ip"];
	        this.rtt_ms = source["rtt_ms"];
	        this.success = source["success"];
	        this.error_msg = source["error_msg"];
	    }
	}
	export class PingSummary {
	    target: string;
	    ip: string;
	    hostname?: string;
	    whois?: WhoisInfo;
	    sent: number;
	    received: number;
	    loss: number;
	    min_rtt_ms: number;
	    max_rtt_ms: number;
	    avg_rtt_ms: number;
	    jitter_ms: number;
	    results: PingLine[];
	    total_time: number;
	
	    static createFrom(source: any = {}) {
	        return new PingSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.target = source["target"];
	        this.ip = source["ip"];
	        this.hostname = source["hostname"];
	        this.whois = this.convertValues(source["whois"], WhoisInfo);
	        this.sent = source["sent"];
	        this.received = source["received"];
	        this.loss = source["loss"];
	        this.min_rtt_ms = source["min_rtt_ms"];
	        this.max_rtt_ms = source["max_rtt_ms"];
	        this.avg_rtt_ms = source["avg_rtt_ms"];
	        this.jitter_ms = source["jitter_ms"];
	        this.results = this.convertValues(source["results"], PingLine);
	        this.total_time = source["total_time"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TraceLine {
	    number: number;
	    ip?: string;
	    hostname?: string;
	    rtt_ms?: number[];
	    success: boolean;
	    reached: boolean;
	    error_msg?: string;
	    whois?: WhoisInfo;
	    duration?: number;
	
	    static createFrom(source: any = {}) {
	        return new TraceLine(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.number = source["number"];
	        this.ip = source["ip"];
	        this.hostname = source["hostname"];
	        this.rtt_ms = source["rtt_ms"];
	        this.success = source["success"];
	        this.reached = source["reached"];
	        this.error_msg = source["error_msg"];
	        this.whois = this.convertValues(source["whois"], WhoisInfo);
	        this.duration = source["duration"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TraceSummary {
	    target: string;
	    ip: string;
	    hops: TraceLine[];
	
	    static createFrom(source: any = {}) {
	        return new TraceSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.target = source["target"];
	        this.ip = source["ip"];
	        this.hops = this.convertValues(source["hops"], TraceLine);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class WhoisSummary {
	    target: string;
	    whois?: WhoisInfo;
	
	    static createFrom(source: any = {}) {
	        return new WhoisSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.target = source["target"];
	        this.whois = this.convertValues(source["whois"], WhoisInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace main {
	
	export class Request {
	    target: string;
	    count: number;
	    continuous: boolean;
	    intervalMs: number;
	    timeoutMs: number;
	    ipv4Only: boolean;
	    ipv6Only: boolean;
	    ptr: boolean;
	    whois: boolean;
	    whoisServer: string;
	    maxHops: number;
	    probes: number;
	
	    static createFrom(source: any = {}) {
	        return new Request(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.target = source["target"];
	        this.count = source["count"];
	        this.continuous = source["continuous"];
	        this.intervalMs = source["intervalMs"];
	        this.timeoutMs = source["timeoutMs"];
	        this.ipv4Only = source["ipv4Only"];
	        this.ipv6Only = source["ipv6Only"];
	        this.ptr = source["ptr"];
	        this.whois = source["whois"];
	        this.whoisServer = source["whoisServer"];
	        this.maxHops = source["maxHops"];
	        this.probes = source["probes"];
	    }
	}

}

