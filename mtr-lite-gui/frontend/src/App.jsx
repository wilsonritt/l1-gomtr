import {useEffect, useMemo, useRef, useState} from 'react';
import './App.css';
import logoImage from './assets/images/logo.png';
import {ExportResult, ResetResults, RunMTR, RunPing, RunWhois, Stop} from '../wailsjs/go/main/App';
import {BrowserOpenURL, ClipboardSetText, EventsOff, EventsOn} from '../wailsjs/runtime/runtime';

const modes = [
    {id: 'ping', label: 'Ping'},
    {id: 'mtr', label: 'MTR'},
    {id: 'whois', label: 'WHOIS'},
];

const emptyState = {
    status: 'idle',
    error: '',
    pingStart: null,
    pingLines: [],
    pingSummary: null,
    mtrSummary: null,
    mtrProgress: null,
    whoisSummary: null,
};

function App() {
    const [mode, setMode] = useState('mtr');
    const [target, setTarget] = useState('8.8.8.8');
    const [count, setCount] = useState(4);
    const [continuous, setContinuous] = useState(true);
    const [intervalMs, setIntervalMs] = useState(1000);
    const [timeoutMs, setTimeoutMs] = useState(1000);
    const [maxHops, setMaxHops] = useState(30);
    const [chartPointLimit, setChartPointLimit] = useState(60);
    const [warnMs, setWarnMs] = useState(30);
    const [redMs, setRedMs] = useState(50);
    const [chartMenuOpen, setChartMenuOpen] = useState(false);
    const [exportMenuOpen, setExportMenuOpen] = useState(false);
    const [darkMode, setDarkMode] = useState(true);
    const [probes] = useState(3);
    const [ipv4Only, setIPv4Only] = useState(false);
    const [ipv6Only, setIPv6Only] = useState(false);
    const [ptr, setPtr] = useState(true);
    const [whois, setWhois] = useState(false);
    const [whoisServer, setWhoisServer] = useState('auto');
    const [result, setResult] = useState(emptyState);
    const [toast, setToast] = useState(null);
    const [running, setRunning] = useState(false);
    const [mtrPointTimes, setMtrPointTimes] = useState({});
    const [pingWidths, setPingWidths] = useState([54, 420, 110, 260]);
    const [mtrWidths, setMtrWidths] = useState([48, 420, 78, 78, 86, 78, 78, 82, 86, 86]);
    const intervalNumber = Number(intervalMs);
    const timeoutNumber = Number(timeoutMs);
    const timingInvalid = Number.isFinite(intervalNumber) && Number.isFinite(timeoutNumber) && timeoutNumber > intervalNumber;

    useEffect(() => {
        const handlers = [
            EventsOn('ping:start', (summary) => setResult((current) => ({...current, pingStart: summary}))),
            EventsOn('ping:line', (line) => setResult((current) => ({...current, pingLines: [...current.pingLines, {...line, recordedAt: new Date().toISOString()}]}))),
            EventsOn('ping:summary', (summary) => setResult((current) => ({...current, pingSummary: summary}))),
            EventsOn('mtr:summary', (summary) => {
                setMtrPointTimes((currentTimes) => {
                    const enriched = attachMTRPointTimes(summary, currentTimes);
                    setResult((current) => ({...current, mtrSummary: mergeMTRSummary(current.mtrSummary, enriched.summary)}));
                    return enriched.times;
                });
            }),
            EventsOn('mtr:progress', (progress) => setResult((current) => ({...current, mtrProgress: progress}))),
            EventsOn('mtr:done', (summary) => {
                setMtrPointTimes((currentTimes) => {
                    const enriched = attachMTRPointTimes(summary, currentTimes);
                    setResult((current) => ({...current, mtrSummary: mergeMTRSummary(current.mtrSummary, enriched.summary), mtrProgress: null}));
                    return enriched.times;
                });
            }),
        ];

        return () => {
            handlers.forEach((off) => {
                if (typeof off === 'function') {
                    off();
                }
            });
            ['ping:start', 'ping:line', 'ping:summary', 'mtr:summary', 'mtr:progress', 'mtr:done'].forEach(EventsOff);
        };
    }, []);

    useEffect(() => {
        function closeMenus(event) {
            if (event.target.closest('.menu-wrap')) {
                return;
            }

            setChartMenuOpen(false);
            setExportMenuOpen(false);
        }

        document.addEventListener('mousedown', closeMenus);
        return () => document.removeEventListener('mousedown', closeMenus);
    }, []);

    useEffect(() => {
        function blockAppZoom(event) {
            if (event.ctrlKey) {
                event.preventDefault();
            }
        }

        function blockZoomShortcuts(event) {
            if (!event.ctrlKey) {
                return;
            }
            if (['+', '-', '=', '0', 'NumpadAdd', 'NumpadSubtract', 'Numpad0'].includes(event.key) || ['Equal', 'Minus', 'Digit0'].includes(event.code)) {
                event.preventDefault();
            }
        }

        document.addEventListener('wheel', blockAppZoom, {passive: false, capture: true});
        document.addEventListener('keydown', blockZoomShortcuts, {capture: true});
        return () => {
            document.removeEventListener('wheel', blockAppZoom, {capture: true});
            document.removeEventListener('keydown', blockZoomShortcuts, {capture: true});
        };
    }, []);

    const request = useMemo(() => ({
        target,
        count: continuous ? 0 : Number(count),
        continuous,
        intervalMs: Number(intervalMs),
        timeoutMs: Number(timeoutMs),
        ipv4Only,
        ipv6Only,
        ptr,
        whois,
        whoisServer,
        maxHops: Number(maxHops),
        probes: Number(probes),
    }), [target, count, continuous, intervalMs, timeoutMs, ipv4Only, ipv6Only, ptr, whois, whoisServer, maxHops, probes]);

    function showToast(message) {
        setToast({message, id: Date.now(), closing: false});
    }

    useEffect(() => {
        if (!toast) {
            return undefined;
        }

        const fadeTimer = window.setTimeout(() => {
            setToast((current) => current?.id === toast.id ? {...current, closing: true} : current);
        }, 2700);
        const removeTimer = window.setTimeout(() => setToast(null), 3000);
        return () => {
            window.clearTimeout(fadeTimer);
            window.clearTimeout(removeTimer);
        };
    }, [toast?.id]);

    function closeToast() {
        setToast((current) => current ? {...current, closing: true} : current);
        window.setTimeout(() => setToast(null), 220);
    }

    async function run() {
        if (!target.trim()) {
            setResult({...emptyState, status: 'error', error: 'Informe um host ou IP.'});
            return;
        }
        if (timingInvalid) {
            setResult({...emptyState, status: 'error', error: 'O timeout precisa ser menor ou igual ao intervalo.'});
            return;
        }

        setResult({...emptyState, status: 'running'});
        setMtrPointTimes({});
        setRunning(true);

        try {
            if (mode === 'ping') {
                const summary = await RunPing(request);
                setResult((current) => ({...current, status: 'done', pingSummary: summary}));
                return;
            }

            if (mode === 'whois') {
                const summary = await RunWhois(request);
                setResult((current) => ({...current, status: 'done', whoisSummary: summary}));
                return;
            }

            const summary = await RunMTR(request);
            setMtrPointTimes((currentTimes) => {
                const enriched = attachMTRPointTimes(summary, currentTimes);
                setResult((current) => ({...current, status: 'done', mtrSummary: mergeMTRSummary(current.mtrSummary, enriched.summary)}));
                return enriched.times;
            });
        } catch (error) {
            setResult((current) => ({
                ...current,
                status: current.status === 'stopping' ? 'done' : 'error',
                error: current.status === 'stopping' ? '' : String(error),
            }));
        } finally {
            setRunning(false);
        }
    }

    async function stop() {
        setResult((current) => ({...current, status: 'stopping'}));
        await Stop();
    }

    async function resetResults() {
        setMtrPointTimes({});
        setResult({...emptyState, status: running ? 'running' : 'idle'});
        if (running) {
            await ResetResults();
        }
    }

    function submitRunShortcut(event) {
        if (event.key !== 'Enter') {
            return;
        }

        event.preventDefault();
        if (result.status === 'stopping') {
            return;
        }
        if (timingInvalid && !running) {
            setResult({...emptyState, status: 'error', error: 'O timeout precisa ser menor ou igual ao intervalo.'});
            return;
        }
        if (running) {
            stop();
            return;
        }

        run();
    }

    async function exportResult(format) {
        if (format === 'html') {
            const payload = buildExportPayload('mtr', result);
            if (!payload) {
                setResult((current) => ({...current, error: 'Ainda nao ha mapa para exportar.'}));
                return;
            }

            const svgMarkup = buildRouteMapSvgMarkup(
                result.mtrSummary?.hops || [],
                result.mtrSummary?.ip || '',
                {chartPointLimit, warnMs, redMs},
                'loss',
                {ip: true, hostname: false, hop: true, loss: true, latency: true, avg: true},
            );
            const chartsMarkup = buildLatencyChartsExportMarkup(payload.summary?.hops || [], {warnMs, redMs});
            const content = formatRouteMapExport(svgMarkup, formatTextExport(payload), chartsMarkup);
            const path = await ExportResult('html', content);
            if (path) {
                showToast(`Exportado: ${path}`);
            }
            return;
        }

        const payload = buildExportPayload(mode, result);
        if (!payload) {
            setResult((current) => ({...current, error: 'Ainda não há dados para exportar.'}));
            return;
        }

        const content = format === 'json' ? JSON.stringify(payload, null, 2) : formatTextExport(payload);
        const path = await ExportResult(format, content);
        if (path) {
            showToast(`Exportado: ${path}`);
        }
    }

    async function exportRouteMap(svgMarkup) {
        const payload = buildExportPayload('mtr', result);
        if (!payload || !svgMarkup) {
            setResult((current) => ({...current, error: 'Ainda nÃ£o hÃ¡ mapa para exportar.'}));
            return;
        }

        const chartsMarkup = buildLatencyChartsExportMarkup(payload.summary?.hops || [], {warnMs, redMs});
        const content = formatRouteMapExport(svgMarkup, formatTextExport(payload), chartsMarkup);
        const path = await ExportResult('html', content);
        if (path) {
            showToast(`Exportado: ${path}`);
        }
    }

    async function copyExportText() {
        const payload = buildExportPayload(mode, result);
        if (!payload) {
            setResult((current) => ({...current, error: 'Ainda não há dados para copiar.'}));
            return;
        }

        await ClipboardSetText(formatTextExport(payload));
        setExportMenuOpen(false);
        showToast('Copiado: resultado em texto');
    }

    async function copyValue(value) {
        if (!value || value === '*') {
            return;
        }

        await ClipboardSetText(value);
        showToast(`Copiado: ${value}`);
    }

    function updateIntervalMs(value) {
        setIntervalMs(value);
    }

    function updateTimeoutMs(value) {
        setTimeoutMs(value);
    }

    function changeMode(nextMode) {
        setMode(nextMode);
        setResult(emptyState);
        if (nextMode === 'ping') {
            setContinuous(false);
            setCount(4);
        } else if (nextMode === 'mtr') {
            setContinuous(true);
        } else {
            setContinuous(false);
        }
    }

    function selectFamily(family) {
        setIPv4Only(family === 'ipv4');
        setIPv6Only(family === 'ipv6');
        if (family === 'auto') {
            setIPv4Only(false);
            setIPv6Only(false);
        }
    }

    function resizeColumn(widths, setWidths, index, event) {
        event.preventDefault();
        event.stopPropagation();

        const startX = event.clientX;
        const startWidth = widths[index];

        function onMove(moveEvent) {
            const next = Math.max(index === 1 ? 180 : 48, startWidth + moveEvent.clientX - startX);
            setWidths((current) => current.map((width, widthIndex) => widthIndex === index ? next : width));
        }

        function onUp() {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
        }

        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
    }

    return (
        <main className={`app-shell ${darkMode ? 'dark' : ''}`}>
            <section className="toolbar" aria-label="Controles de diagnostico">
                <div className="brand">
                    <button className="logo-link" onClick={() => BrowserOpenURL('https://linktr.ee/l1consultoria')} title="L1 Consultoria">
                        <img src={logoImage} alt="L1 Consultoria" />
                    </button>
                </div>

                <div className="target-control">
                    <input id="target" aria-label="Destino" placeholder="Destino" value={target} onChange={(event) => setTarget(event.target.value)} onKeyDown={submitRunShortcut} />
                </div>

                <div className="segmented" aria-label="Modo">
                    {modes.map((item) => (
                        <button key={item.id} className={mode === item.id ? 'active' : ''} onClick={() => changeMode(item.id)} disabled={running || result.status === 'stopping'}>
                            {item.label}
                        </button>
                    ))}
                </div>

                <button
                    className={running || result.status === 'stopping' ? 'stop-button' : 'run-button'}
                    onClick={running || result.status === 'stopping' ? stop : run}
                    disabled={result.status === 'stopping' || (!running && timingInvalid)}
                    title={timingInvalid && !running ? 'Timeout ms precisa ser menor ou igual ao Intervalo ms' : undefined}
                >
                    {result.status === 'stopping' && <span className="button-spinner" aria-hidden="true" />}
                    {result.status === 'stopping' ? 'Parando' : running ? 'Parar' : 'Iniciar'}
                </button>
                <button
                    className="reset-button"
                    onClick={resetResults}
                    disabled={result.status === 'stopping'}
                    title="Limpar resultados sem parar o monitoramento"
                >
                    Resetar
                </button>
                <div className="menu-wrap">
                    <button className="icon-button" onClick={() => setChartMenuOpen((open) => !open)} title="Configurações do gráfico" aria-label="Configurações do gráfico">
                        <span className="chart-icon" aria-hidden="true" />
                    </button>
                    {chartMenuOpen && (
                        <div className="dropdown-panel chart-settings-panel">
                            <NumberField label="Pontos no gráfico" value={chartPointLimit} min={1} onChange={setChartPointLimit} />
                            <NumberField label="Latência amarela ms" value={warnMs} min={1} onChange={setWarnMs} />
                            <NumberField label="Latência vermelha ms" value={redMs} min={1} onChange={setRedMs} />
                        </div>
                    )}
                </div>

                <div className="menu-wrap">
                    <button className="icon-button" onClick={() => setExportMenuOpen((open) => !open)} title="Exportar ou copiar resultado" aria-label="Exportar ou copiar resultado">
                        <span className="export-icon" aria-hidden="true" />
                    </button>
                    {exportMenuOpen && (
                        <div className="dropdown-panel export-panel">
                            <button onClick={() => { setExportMenuOpen(false); exportResult('txt'); }}>Exportar TXT</button>
                            <button onClick={() => { setExportMenuOpen(false); exportResult('json'); }}>Exportar JSON</button>
                            <button onClick={() => { setExportMenuOpen(false); exportResult('html'); }}>Exportar HTML</button>
                            <button onClick={copyExportText}>Copiar TXT</button>
                        </div>
                    )}
                </div>

                <button className="icon-button" onClick={() => setDarkMode((enabled) => !enabled)} title={darkMode ? 'Modo claro' : 'Modo escuro'} aria-label={darkMode ? 'Modo claro' : 'Modo escuro'}>
                    <span className={darkMode ? 'sun-icon' : 'moon-icon'} aria-hidden="true" />
                </button>
            </section>

            <section className="settings">
                <label className="toggle-check" title="Executa continuamente até você parar">
                    <input type="checkbox" checked={continuous} onChange={(event) => setContinuous(event.target.checked)} />
                    <span>Contínuo</span>
                </label>
                <NumberField label="Pacotes" value={count} min={1} onChange={setCount} disabled={continuous} />
                <NumberField label="Intervalo ms" value={intervalMs} min={1} onChange={updateIntervalMs} />
                <NumberField
                    label="Timeout ms"
                    value={timeoutMs}
                    min={1}
                    onChange={updateTimeoutMs}
                    invalid={timingInvalid}
                    title="Timeout ms precisa ser menor ou igual ao Intervalo ms"
                />
                <NumberField label="Max hops" value={maxHops} min={1} onChange={setMaxHops} />

                <div className="segmented small" aria-label="Familia IP">
                    <button className={!ipv4Only && !ipv6Only ? 'active' : ''} onClick={() => selectFamily('auto')}>Auto</button>
                    <button className={ipv4Only ? 'active' : ''} onClick={() => selectFamily('ipv4')}>IPv4</button>
                    <button className={ipv6Only ? 'active' : ''} onClick={() => selectFamily('ipv6')}>IPv6</button>
                </div>

                <label className="toggle-check" title="Resolve DNS reverso dos IPs encontrados">
                    <input type="checkbox" checked={ptr} onChange={(event) => setPtr(event.target.checked)} />
                    <span>PTR reverso</span>
                </label>
                <label className="toggle-check" title="Consulta ASN, organização, país e bloco via WHOIS">
                    <input type="checkbox" checked={whois} onChange={(event) => setWhois(event.target.checked)} />
                    <span>WHOIS</span>
                </label>
                <label className="select-field" title="Servidor usado quando WHOIS estiver ativo">
                    <span>Servidor WHOIS</span>
                    <select value={whoisServer} onChange={(event) => setWhoisServer(event.target.value)}>
                        <option value="auto">Auto/IANA</option>
                        <option value="arin">ARIN</option>
                        <option value="ripe">RIPE</option>
                        <option value="apnic">APNIC</option>
                        <option value="lacnic">LACNIC</option>
                        <option value="afrinic">AFRINIC</option>
                        <option value="registro.br">Registro.br</option>
                    </select>
                </label>
            </section>

            {result.error && <div className="error">{result.error}</div>}
            {toast && <Toast message={toast.message} closing={toast.closing} onClose={closeToast} />}

            <section className="result-area">
                {mode === 'ping' && <PingView result={result} widths={pingWidths} chartConfig={{chartPointLimit, warnMs, redMs}} onResize={(index, event) => resizeColumn(pingWidths, setPingWidths, index, event)} onCopy={copyValue} />}
                {mode === 'mtr' && <MTRView result={result} widths={mtrWidths} chartConfig={{chartPointLimit, warnMs, redMs}} onResize={(index, event) => resizeColumn(mtrWidths, setMtrWidths, index, event)} onCopy={copyValue} onExportRouteMap={exportRouteMap} />}
                {mode === 'whois' && <WhoisView result={result} onCopy={copyValue} />}
            </section>
        </main>
    );
}

function NumberField({label, value, onChange, min, max, disabled, invalid, title}) {
    return (
        <label className={`number-field ${invalid ? 'invalid' : ''}`} title={title}>
            <span>{label}</span>
            <input
                type="number"
                min={min}
                max={max}
                value={value}
                disabled={disabled}
                aria-invalid={invalid ? 'true' : undefined}
                onChange={(event) => onChange(event.target.value)}
            />
        </label>
    );
}

function PingView({result, widths, chartConfig, onResize, onCopy}) {
    const summary = result.pingSummary || buildLivePingSummary(result.pingStart, result.pingLines);

    return (
        <>
            <div className="summary-strip">
                <Metric label="Alvo" value={summary?.target || result.pingStart?.target || '-'} />
                <Metric label="IP" value={summary?.ip || result.pingStart?.ip || '-'} />
                <Metric label="Recebidos" value={summary ? `${summary.received}/${summary.sent}` : '-'} />
                <Metric label="Perda" value={summary ? `${summary.loss.toFixed(1)}%` : '-'} />
                <Metric label="Best" value={summary ? `${summary.min_rtt_ms}ms` : '-'} />
                <Metric label="Min" value={summary ? `${summary.min_rtt_ms}ms` : '-'} />
                <Metric label="Max" value={summary ? `${summary.max_rtt_ms}ms` : '-'} />
                <Metric label="Media" value={summary ? `${summary.avg_rtt_ms.toFixed(1)}ms` : '-'} />
                <Metric label="Jitter" value={summary ? `${summary.jitter_ms.toFixed(1)}ms` : '-'} />
            </div>
            <WhoisInlineCard whois={summary?.whois} />

            <section className="chart-panel">
                <h2>Latência <span>(shift + scroll para mover)</span></h2>
                <LatencyChart points={result.pingLines.map((line) => ({value: line.rtt_ms, time: line.recordedAt, success: line.success, error: line.error_msg}))} {...chartConfig} />
            </section>

            <div className="table-wrap">
                <table style={{minWidth: `${sum(widths)}px`}}>
                    <colgroup>
                        {widths.map((width, index) => <col key={index} style={{width: `${width}px`}} />)}
                    </colgroup>
                    <thead>
                    <tr>
                        {['Seq', 'IP', 'RTT', 'Status'].map((label, index) => <ResizableHeader key={label} label={label} index={index} onResize={onResize} />)}
                    </tr>
                    </thead>
                    <tbody>
                    {result.pingLines.map((line) => (
                        <tr key={line.seq}>
                            <td>{line.seq}</td>
                            <td className="copy-cell" title="Clique para copiar" onClick={() => onCopy(line.ip)}>{line.ip}</td>
                            <td>{line.success ? `${line.rtt_ms}ms` : '-'}</td>
                            <td className={line.success ? 'ok' : 'bad'}>{line.success ? 'ok' : line.error_msg}</td>
                        </tr>
                    ))}
                    </tbody>
                </table>
            </div>
        </>
    );
}

function MTRView({result, widths, chartConfig, onResize, onCopy, onExportRouteMap}) {
    const routes = result.mtrSummary?.routes || [];
    const [routeView, setRouteView] = useState('current');
    const [mapRouteView, setMapRouteView] = useState('all');
    const [visualMode, setVisualMode] = useState('charts');
    const [nodeColorMode, setNodeColorMode] = useState('loss');
    const [nodeLabels, setNodeLabels] = useState({ip: true, hostname: false, hop: true, loss: false, latency: false, avg: false});
    const currentRoute = routes.find((route) => route.current) || routes[routes.length - 1];
    const liveHops = result.mtrSummary?.current_hops || [];
    const resolveRouteHops = (view) => {
        const selectedRoute = view.startsWith('route:')
            ? routes.find((route) => String(route.id) === view.slice(6))
            : null;
        return selectedRoute?.hops
            || (view === 'all' ? result.mtrSummary?.hops : currentRoute?.hops)
            || (routes.length === 0 ? liveHops : [])
            || [];
    };
    const baseHops = resolveRouteHops(routeView);
    const hops = routeView === 'current' ? mergeLiveMTRHops(baseHops, liveHops) : baseHops;
    const mapHops = resolveRouteHops(mapRouteView);
    const progress = result.mtrProgress;

    function toggleNodeLabel(label) {
        setNodeLabels((current) => ({...current, [label]: !current[label]}));
    }

    return (
        <>
            {progress && <MTRProgressBar progress={progress} />}
            {routes.length > 0 && (
                <div className="mtr-view-toolbar route-selector-toolbar">
                    <div className="segmented small route-selector" aria-label="Sequencia da rota">
                        <button className={routeView === 'current' ? 'active' : ''} onClick={() => setRouteView('current')}>Atual</button>
                        <button className={routeView === 'all' ? 'active' : ''} onClick={() => setRouteView('all')}>Todas</button>
                        {routes.map((route) => (
                            <button key={route.id} className={routeView === `route:${route.id}` ? 'active' : ''} onClick={() => setRouteView(`route:${route.id}`)}>
                                Rota {route.id}{route.current ? ' *' : ''}
                            </button>
                        ))}
                    </div>
                </div>
            )}
            <div className="table-wrap">
                <table style={{minWidth: `${sum(widths)}px`}}>
                    <colgroup>
                        {widths.map((width, index) => <col key={index} style={{width: `${width}px`}} />)}
                    </colgroup>
                    <thead>
                    <tr>
                        {['Hop', 'Host', 'Sent', 'Recv', 'Loss', 'Last', 'Best', 'Avg', 'Worst', 'Jitter'].map((label, index) => <ResizableHeader key={label} label={label} index={index} onResize={onResize} />)}
                    </tr>
                    </thead>
                    <tbody>
                    {hops.map((hop) => (
                        <tr key={hop.number}>
                            <td>{hop.number}</td>
                            <td className="copy-cell" title="Clique para copiar o IP" onClick={() => onCopy(hop.ip)}>
                                <div className="host-main">{hop.hostname ? `${hop.hostname} (${hop.ip})` : hop.ip || '*'}</div>
                                {hop.whois && <div className="whois-line">{formatWhois(hop.whois)}</div>}
                            </td>
                            <td>{hop.sent}</td>
                            <td>{hop.received}</td>
                            <td className={hop.loss > 0 ? 'warn' : 'ok'}>{hop.loss.toFixed(1)}%</td>
                            <td>{hop.last_rtt_ms}ms</td>
                            <td>{hop.best_rtt_ms}ms</td>
                            <td>{hop.avg_rtt_ms.toFixed(1)}ms</td>
                            <td>{hop.worst_rtt_ms}ms</td>
                            <td>{hop.jitter_ms.toFixed(1)}ms</td>
                        </tr>
                    ))}
                    </tbody>
                </table>
            </div>

            <div className="mtr-view-toolbar">
                <div className="segmented small" aria-label="Visualizacao MTR">
                    <button className={visualMode === 'charts' ? 'active' : ''} onClick={() => setVisualMode('charts')}>Gráficos por hop</button>
                    <button className={visualMode === 'nodes' ? 'active' : ''} onClick={() => setVisualMode('nodes')}>Mapa da rota</button>
                </div>
                {visualMode === 'nodes' && (
                    <>
                        <div className="segmented small" aria-label="Cor dos nos">
                            <button className={nodeColorMode === 'loss' ? 'active' : ''} onClick={() => setNodeColorMode('loss')}>Cor por perda</button>
                            <button className={nodeColorMode === 'latency' ? 'active' : ''} onClick={() => setNodeColorMode('latency')}>Cor por latência</button>
                        </div>
                        <div className="segmented small" aria-label="Labels dos nos">
                            <button className={nodeLabels.ip ? 'active' : ''} onClick={() => toggleNodeLabel('ip')}>IP</button>
                            <button className={nodeLabels.hostname ? 'active' : ''} onClick={() => toggleNodeLabel('hostname')}>Host</button>
                            <button className={nodeLabels.hop ? 'active' : ''} onClick={() => toggleNodeLabel('hop')}>Hop</button>
                            <button className={nodeLabels.loss ? 'active' : ''} onClick={() => toggleNodeLabel('loss')}>Perda</button>
                            <button className={nodeLabels.latency ? 'active' : ''} onClick={() => toggleNodeLabel('latency')}>Lat.</button>
                            <button className={nodeLabels.avg ? 'active' : ''} onClick={() => toggleNodeLabel('avg')}>Avg</button>
                        </div>
                        {routes.length > 0 && (
                            <div className="segmented small route-selector" aria-label="Rotas exibidas no mapa">
                                <button className={mapRouteView === 'all' ? 'active' : ''} onClick={() => setMapRouteView('all')}>Todas</button>
                                <button className={mapRouteView === 'current' ? 'active' : ''} onClick={() => setMapRouteView('current')}>Atual</button>
                                {routes.map((route) => (
                                    <button key={route.id} className={mapRouteView === `route:${route.id}` ? 'active' : ''} onClick={() => setMapRouteView(`route:${route.id}`)}>
                                        Rota {route.id}{route.current ? ' *' : ''}
                                    </button>
                                ))}
                            </div>
                        )}
                    </>
                )}
            </div>

            {visualMode === 'charts' && (
                <section className="hop-charts">
                    {hops.map((hop) => (
                        <div className="hop-chart" key={hop.number}>
                            <div className="hop-chart-title">
                                <strong>Hop {hop.number}</strong>
                                <span>{hop.hostname || hop.ip || '*'}</span>
                                <em>(shift + scroll para mover)</em>
                            </div>
                            <LatencyChart points={buildHopChartPoints(hop)} loss={hop.loss} {...chartConfig} />
                        </div>
                    ))}
                </section>
            )}

            {visualMode === 'nodes' && (
                <RouteNodeView hops={mapHops} targetIP={result.mtrSummary?.ip || ''} colorMode={nodeColorMode} labels={nodeLabels} chartConfig={chartConfig} onCopy={onCopy} onExport={onExportRouteMap} />
            )}
        </>
    );
}

function MTRProgressBar({progress}) {
    const maxHops = Math.max(1, progress.max_hops || 1);
    const currentHop = clamp(progress.hop || 0, 0, maxHops);
    const percent = progress.phase === 'round-done' ? 100 : (currentHop / maxHops) * 100;
    const isWaiting = progress.phase === 'checking';
    const isTimeout = progress.phase === 'timeout';
    const label = progress.phase === 'round-done'
        ? progress.message || `Rodada ${progress.round} concluida`
        : `Rodada ${progress.round} · ${progress.message || `checando hop ${progress.hop}`}`;

    return (
        <div className={`mtr-progress ${isWaiting ? 'waiting' : ''} ${isTimeout ? 'timeout' : ''}`}>
            <div className="mtr-progress-text">
                <span>{label}</span>
                {progress.hop > 0 && <strong>Hop {progress.hop}/{maxHops}</strong>}
            </div>
            <div className="mtr-progress-track">
                <div className="mtr-progress-fill" style={{width: `${percent}%`}} />
            </div>
        </div>
    );
}

function RouteNodeView({hops, targetIP, colorMode, labels, chartConfig, onCopy, onExport}) {
    const [hover, setHover] = useState(null);
    const [zoom, setZoom] = useState(1);
    const svgRef = useRef(null);
    const scrollRef = useRef(null);
    const dragRef = useRef(null);
    const graph = useMemo(() => buildRouteGraph(hops, targetIP, chartConfig, colorMode), [hops, targetIP, chartConfig, colorMode]);

    useEffect(() => () => stopDragMap(), []);

    function changeZoom(delta) {
        setZoom((current) => clamp(Number((current + delta).toFixed(2)), 0.45, 2.25));
    }

    function resetZoom() {
        setZoom(1);
    }

    function zoomWithWheel(event) {
        event.preventDefault();
        event.stopPropagation();
        event.nativeEvent?.stopImmediatePropagation?.();

        if (!event.ctrlKey) {
            const scroll = scrollRef.current;
            if (scroll) {
                scroll.scrollLeft += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
            }
            return;
        }

        changeZoom(event.deltaY < 0 ? 0.1 : -0.1);
    }

    function startDrag(event) {
        if (event.button !== 0 || event.target.closest('.route-node-group')) {
            return;
        }

        const scroll = scrollRef.current;
        if (!scroll) {
            return;
        }

        event.preventDefault();
        dragRef.current = {
            x: event.clientX,
            y: event.clientY,
            left: scroll.scrollLeft,
            top: scroll.scrollTop,
        };
        scroll.classList.add('dragging');
        window.addEventListener('mousemove', dragMap);
        window.addEventListener('mouseup', stopDragMap);
    }

    function dragMap(event) {
        const drag = dragRef.current;
        const scroll = scrollRef.current;
        if (!drag || !scroll) {
            return;
        }

        scroll.scrollLeft = drag.left - (event.clientX - drag.x);
        scroll.scrollTop = drag.top - (event.clientY - drag.y);
    }

    function stopDragMap() {
        scrollRef.current?.classList.remove('dragging');
        dragRef.current = null;
        window.removeEventListener('mousemove', dragMap);
        window.removeEventListener('mouseup', stopDragMap);
    }

    function exportMap() {
        onExport?.(buildRouteMapSvgMarkup(hops, targetIP, chartConfig, colorMode, {
            ...labels,
            loss: true,
            latency: true,
            avg: true,
        }));
    }

    function showTooltip(event, node) {
        const rawX = event.clientX + 14;
        const rawY = event.clientY + 14;
        const openLeft = rawX + 310 > window.innerWidth;
        const openUp = rawY + 260 > window.innerHeight;
        setHover({
            node,
            x: openLeft ? event.clientX - 14 : rawX,
            y: openUp ? event.clientY - 14 : rawY,
            openLeft,
            openUp,
        });
    }

    return (
        <section className="route-node-view">
            <div className="route-node-zoom" aria-label="Zoom do mapa da rota">
                <button type="button" onClick={() => changeZoom(-0.15)} title="Diminuir zoom">-</button>
                <button type="button" onClick={resetZoom} title="Restaurar zoom">{Math.round(zoom * 100)}%</button>
                <button type="button" onClick={() => changeZoom(0.15)} title="Aumentar zoom">+</button>
                <button type="button" className="route-node-export-button" onClick={exportMap} title="Exportar mapa"><span className="save-icon" aria-hidden="true" /></button>
            </div>
            <div className="route-node-scroll" ref={scrollRef} onWheel={zoomWithWheel} onMouseDown={startDrag}>
                <svg ref={svgRef} className="route-node-svg" style={{width: `${graph.width * zoom}px`, height: `${graph.height * zoom}px`}} viewBox={`0 0 ${graph.width} ${graph.height}`} role="img" aria-label="Visualizacao por nos da rota">
                    {graph.edges.map((edge) => (
                        <path key={edge.key} className="route-edge" d={edge.path} />
                    ))}
                    {graph.nodes.map((node) => (
                        <g key={node.key} className="route-node-group" onMouseEnter={(event) => showTooltip(event, node)} onMouseMove={(event) => showTooltip(event, node)} onMouseLeave={() => setHover(null)} onClick={() => node.ip && onCopy(node.ip)}>
                            <RouteNodeShape node={node} />
                            {nodeLabelLines(node, labels, 'top').length > 0 && (
                                <text className="route-node-label route-node-label-top" x={node.x} y={node.y - 22} textAnchor="middle">
                                    {nodeLabelLines(node, labels, 'top').map((line, index) => <tspan key={line} x={node.x} dy={index === 0 ? 0 : 12}>{line}</tspan>)}
                                </text>
                            )}
                            {nodeLabelLines(node, labels, 'bottom').length > 0 && (
                                <text className="route-node-label" x={node.x} y={node.y + 28} textAnchor="middle">
                                    {nodeLabelLines(node, labels, 'bottom').map((line, index) => <tspan key={line} x={node.x} dy={index === 0 ? 0 : 12}>{line}</tspan>)}
                                </text>
                            )}
                        </g>
                    ))}
                </svg>
            </div>
            {hover && <RouteNodeTooltip hover={hover} />}
        </section>
    );
}

function RouteNodeShape({node}) {
    if (node.kind === 'source') {
        return <rect className="route-node route-node-source" x={node.x - 11} y={node.y - 11} width="22" height="22" rx="5" fill={node.color} />;
    }

    if (node.kind === 'target') {
        return (
            <>
                <circle className="route-node route-node-target-ring" cx={node.x} cy={node.y} r="13" fill="transparent" />
                <circle className="route-node route-node-target" cx={node.x} cy={node.y} r="9" fill={node.color} />
            </>
        );
    }

    return <circle className="route-node" cx={node.x} cy={node.y} r="10" fill={node.color} />;
}

function RouteNodeTooltip({hover}) {
    const node = hover.node;
    return (
        <div className={`route-node-tooltip ${hover.openLeft ? 'open-left' : ''} ${hover.openUp ? 'open-up' : ''}`} style={{left: `${hover.x}px`, top: `${hover.y}px`}}>
            <strong>{node.title}</strong>
            <span>Hop: {node.hopLabel}</span>
            {node.ip && <span>IP: {node.ip}</span>}
            {node.hostname && <span>Host: {node.hostname}</span>}
            <span>Enviados: {node.sent}</span>
            <span>Recebidos: {node.received}</span>
            <span>Perda: {node.loss.toFixed(1)}%</span>
            <span>Último: {node.lastRTTMs}ms</span>
            <span>Melhor: {node.bestRTTMs}ms</span>
            <span>Média: {node.avgRTTMs.toFixed(1)}ms</span>
            <span>Pior: {node.worstRTTMs}ms</span>
            {node.whois && <span>WHOIS: {formatWhois(node.whois)}</span>}
        </div>
    );
}

function buildRouteGraph(hops, targetIP, chartConfig, colorMode) {
    const nodeMap = new Map();
    const edges = new Map();
    const rounds = new Map();
    const routePaths = [];
    const maxSamples = Math.max(0, ...hops.map((hop) => hop.samples?.length || 0));

    const source = makeRouteNode('source', 0, 'Origem', 'Origem');
    source.kind = 'source';
    source.received = source.sent = maxSamples;
    source.color = '#8cc63f';
    source.layer = 0;
    nodeMap.set(source.key, source);

    hops.forEach((hop) => {
        const samples = hop.samples?.length ? hop.samples : buildLegacySamples(hop);
        const primaryIP = primaryRouteIP(hop, samples);
        samples.forEach((sample, sampleIndex) => {
            const ip = routeSampleIP(hop, sample, primaryIP);
            const hostname = sample.hostname || (ip && ip === hop.ip ? hop.hostname : '');
            const whois = sample.whois || (ip && ip === hop.ip ? hop.whois : null);
            const key = routeNodeKey(ip, hop.number);
            let node = nodeMap.get(key);
            if (!node) {
                const title = ip ? (hostname || ip) : 'Sem resposta';
                node = makeRouteNode(key, hop.number, title, ip ? `${hop.number}` : `${hop.number} *`);
                node.ip = ip;
                node.hostname = hostname;
                node.whois = whois;
                if (ip && ip === targetIP) {
                    node.kind = 'target';
                    node.title = hostname || ip || 'Destino';
                }
                nodeMap.set(key, node);
            }
            if (!node.hostname && hostname) {
                node.hostname = hostname;
                node.title = hostname;
            }
            node.hops.add(hop.number);

            node.sent += 1;
            if (sample.success) {
                node.received += 1;
                node.rtts.push(sample.rtt_ms || 0);
                node.lastRTTMs = sample.rtt_ms || 0;
            }
            if (!node.whois && whois) {
                node.whois = whois;
            }
            const round = sampleRound(sample, sampleIndex);
            if (!rounds.has(round)) {
                rounds.set(round, []);
            }
            rounds.get(round).push({hop: hop.number, key});
        });
    });

    rounds.forEach((items) => {
        const path = [{hop: 0, key: source.key}, ...items.sort((a, b) => a.hop - b.hop)];
        routePaths.push(path.map((item) => item.key));
        path.forEach((item, index) => {
            if (index === 0) {
                return;
            }
            const previous = path[index - 1];
            if (previous.key === item.key) {
                return;
            }
            const edgeKey = `${previous.key}->${item.key}`;
            const edge = edges.get(edgeKey) || {from: previous.key, to: item.key, count: 0};
            edge.count += 1;
            edges.set(edgeKey, edge);
        });
    });

    assignRouteLayers(nodeMap, edges);
    assignRouteLanes(nodeMap, routePaths);

    const columns = new Map();
    nodeMap.forEach((node) => {
        if (!columns.has(node.layer)) {
            columns.set(node.layer, []);
        }
        columns.get(node.layer).push(node);
    });

    const columnNumbers = [...columns.keys()].sort((a, b) => a - b);
    const columnGap = 150;
    const rowGap = 154;
    const paddingX = 76;
    const paddingY = 130;
    const maxLane = Math.max(1, ...[...nodeMap.values()].map((node) => Math.abs(node.lane || 0)));
    const width = Math.max(760, paddingX * 2 + (columnNumbers.length - 1) * columnGap);
    const height = Math.max(390, paddingY * 2 + maxLane * rowGap * 2 + 42);
    const centerY = height / 2;

    columnNumbers.forEach((column, columnIndex) => {
        const nodes = columns.get(column).sort((a, b) => minHop(a) - minHop(b) || a.title.localeCompare(b.title));
        nodes.forEach((node, nodeIndex) => {
            node.x = paddingX + columnIndex * columnGap;
            node.y = centerY + (node.lane || 0) * rowGap + sameLaneOffset(nodes, node, nodeIndex);
            finalizeRouteNode(node, chartConfig, colorMode);
        });
    });

    const edgeList = [...edges.values()]
        .filter((edge) => nodeMap.has(edge.from) && nodeMap.has(edge.to))
        .map((edge) => {
            const from = nodeMap.get(edge.from);
            const to = nodeMap.get(edge.to);
            return {
                key: `${edge.from}->${edge.to}`,
                path: routeEdgePath(from, to),
                count: edge.count,
            };
        });

    return {nodes: [...nodeMap.values()], edges: edgeList, width, height};
}

function routeEdgePath(from, to) {
    const startX = from.x + 12;
    const endX = to.x - 12;
    if (Math.abs(from.y - to.y) < 2) {
        return `M ${startX} ${from.y} H ${endX}`;
    }

    const midX = (startX + endX) / 2;
    return `M ${startX} ${from.y} C ${midX} ${from.y}, ${midX} ${to.y}, ${endX} ${to.y}`;
}

function sampleRound(sample, fallbackIndex) {
    return sample?.round || fallbackIndex + 1;
}

function primaryRouteIP(hop, samples) {
    if (hop?.ip) {
        return hop.ip;
    }

    const counts = new Map();
    (samples || []).forEach((sample) => {
        if (!sample.ip) {
            return;
        }
        counts.set(sample.ip, (counts.get(sample.ip) || 0) + 1);
    });

    let primary = '';
    let max = 0;
    counts.forEach((count, ip) => {
        if (count > max) {
            primary = ip;
            max = count;
        }
    });

    return primary;
}

function routeSampleIP(hop, sample, primaryIP) {
    if (sample?.ip) {
        return sample.ip;
    }

    return primaryIP || hop?.ip || '';
}

function makeRouteNode(key, hop, title, label) {
    return {
        key,
        hop,
        hopLabel: hop === 0 ? 'Origem' : hop,
        hops: new Set(hop > 0 ? [hop] : []),
        kind: '',
        layer: hop,
        title,
        label,
        ip: '',
        hostname: '',
        whois: null,
        sent: 0,
        received: 0,
        loss: 0,
        lastRTTMs: 0,
        bestRTTMs: 0,
        worstRTTMs: 0,
        avgRTTMs: 0,
        rtts: [],
        color: '#9aa6b2',
    };
}

function finalizeRouteNode(node, chartConfig, colorMode) {
    node.hopLabel = routeHopLabel(node);
    node.loss = node.sent > 0 ? ((node.sent - node.received) / node.sent) * 100 : 0;
    if (node.rtts.length > 0) {
        node.bestRTTMs = Math.min(...node.rtts);
        node.worstRTTMs = Math.max(...node.rtts);
        node.avgRTTMs = node.rtts.reduce((total, value) => total + value, 0) / node.rtts.length;
    }

    if (node.kind === 'source') {
        return;
    }
    if (node.received === 0) {
        node.color = '#9aa6b2';
        return;
    }
    if (colorMode === 'latency') {
        node.color = latencyColor(node.avgRTTMs, chartConfig.warnMs, chartConfig.redMs);
        return;
    }

    node.color = lossColor(node.loss);
}

function routeNodeKey(ip, hop) {
    if (ip) {
        return `ip:${ip}`;
    }

    return `no-response:${hop}`;
}

function assignRouteLayers(nodeMap, edges) {
    const incoming = new Map();
    const outgoing = new Map();

    nodeMap.forEach((node) => {
        incoming.set(node.key, 0);
        outgoing.set(node.key, []);
        node.layer = node.kind === 'source' ? 0 : Math.max(1, minHop(node));
    });

    edges.forEach((edge) => {
        if (!nodeMap.has(edge.from) || !nodeMap.has(edge.to)) {
            return;
        }
        outgoing.get(edge.from).push(edge.to);
        incoming.set(edge.to, (incoming.get(edge.to) || 0) + 1);
    });

    const queue = [];
    incoming.forEach((count, key) => {
        if (count === 0) {
            queue.push(key);
        }
    });

    while (queue.length > 0) {
        const key = queue.shift();
        const node = nodeMap.get(key);
        (outgoing.get(key) || []).forEach((nextKey) => {
            const next = nodeMap.get(nextKey);
            if (node && next) {
                next.layer = Math.max(next.layer, node.layer + 1);
            }
            incoming.set(nextKey, incoming.get(nextKey) - 1);
            if (incoming.get(nextKey) === 0) {
                queue.push(nextKey);
            }
        });
    }
}

function assignRouteLanes(nodeMap, routePaths) {
    const uniquePaths = uniqueRoutePaths(routePaths);
    if (uniquePaths.length <= 1) {
        nodeMap.forEach((node) => {
            node.lane = 0;
        });
        return;
    }

    const laneSumByKey = new Map();
    const laneCountByKey = new Map();

    uniquePaths.forEach((path, pathIndex) => {
        const lane = routeLaneValue(pathIndex, uniquePaths.length);
        new Set(path).forEach((key) => {
            laneSumByKey.set(key, (laneSumByKey.get(key) || 0) + lane);
            laneCountByKey.set(key, (laneCountByKey.get(key) || 0) + 1);
        });
    });

    nodeMap.forEach((node) => {
        if (node.kind === 'source') {
            node.lane = 0;
            return;
        }

        const laneCount = laneCountByKey.get(node.key) || 0;
        const laneSum = laneSumByKey.get(node.key) || 0;
        node.lane = laneCount > 0 ? laneSum / laneCount : 0;
    });
}

function uniqueRoutePaths(routePaths) {
    const seen = new Set();
    const candidates = [];

    routePaths.forEach((path) => {
        const compactPath = path.filter(Boolean);
        if (compactPath.length < 2) {
            return;
        }
        const key = compactPath.join('>');
        if (seen.has(key)) {
            return;
        }
        seen.add(key);
        candidates.push(compactPath);
    });

    const sorted = candidates.sort((a, b) => b.length - a.length || a.join('>').localeCompare(b.join('>')));
    return sorted.filter((path, index) => !sorted.some((otherPath, otherIndex) => otherIndex < index && isRoutePrefix(path, otherPath)));
}

function isRoutePrefix(path, otherPath) {
    if (path.length >= otherPath.length) {
        return false;
    }

    return path.every((key, index) => otherPath[index] === key);
}

function routeLaneValue(index, total) {
    if (total <= 1) {
        return 0;
    }

    const distance = Math.floor(index / 2) + 1;
    return index % 2 === 0 ? -distance : distance;
}

function sameLaneOffset(nodes, node, nodeIndex) {
    const sameLaneNodes = nodes.filter((candidate) => Math.abs((candidate.lane || 0) - (node.lane || 0)) < 0.05);
    if (sameLaneNodes.length <= 1) {
        return 0;
    }

    const sameLaneIndex = sameLaneNodes.findIndex((candidate) => candidate.key === node.key);
    return (sameLaneIndex - (sameLaneNodes.length - 1) / 2) * 42 + (nodeIndex * 0);
}

function minHop(node) {
    if (!node?.hops || node.hops.size === 0) {
        return node?.hop || 0;
    }

    return Math.min(...node.hops);
}

function routeHopLabel(node) {
    if (node.kind === 'source') {
        return 'Origem';
    }
    if (!node.hops || node.hops.size === 0) {
        return node.hop;
    }

    return [...node.hops].sort((a, b) => a - b).join(', ');
}

function nodeLabelLines(node, labels, position) {
    if (position === 'bottom') {
        const lines = [];
        if (node.kind === 'source') {
            lines.push('Inicio');
            return lines;
        }
        if (node.kind === 'target') {
            lines.push('Fim');
            if (labels?.hop) {
                lines.push(`Hop ${node.hopLabel}`);
            }
        } else if (labels?.hop) {
            lines.push(`Hop ${node.hopLabel}`);
        }

        if (labels?.loss) {
            lines.push(`Perda ${node.loss.toFixed(1)}%`);
        }
        if (labels?.latency) {
            lines.push(`Lat ${node.lastRTTMs}/${node.bestRTTMs}/${node.worstRTTMs}ms`);
        }
        if (labels?.avg) {
            lines.push(`Avg ${node.avgRTTMs.toFixed(1)}ms`);
        }

        return lines;
    }

    const lines = [];
    if (labels?.ip && node.ip) {
        lines.push(truncateNodeLabel(node.ip));
    }
    if (labels?.hostname && node.hostname && node.hostname !== node.ip) {
        lines.push(truncateNodeLabel(node.hostname));
    }
    return lines;
}

function truncateNodeLabel(value) {
    if (!value) {
        return '';
    }
    const text = String(value);
    return text.length > 28 ? `${text.slice(0, 25)}...` : text;
}

function buildLegacySamples(hop) {
    return (hop.rtt_ms || []).map((rtt) => ({
        ip: hop.ip,
        hostname: hop.hostname,
        whois: hop.whois,
        rtt_ms: rtt,
        success: true,
    }));
}

function lossColor(loss) {
    if (loss <= 0) {
        return '#2fb36d';
    }
    if (loss >= 100) {
        return '#d64545';
    }

    const ratio = loss / 100;
    const r = Math.round(47 + (214 - 47) * ratio);
    const g = Math.round(179 + (69 - 179) * ratio);
    const b = Math.round(109 + (69 - 109) * ratio);
    return `rgb(${r}, ${g}, ${b})`;
}

function latencyColor(value, warnMs, redMs) {
    const warn = Math.max(1, Number(warnMs) || 30);
    const red = Math.max(warn + 1, Number(redMs) || 50);
    if (value < warn) {
        return '#2fb36d';
    }
    if (value >= red) {
        return '#d64545';
    }

    return '#d5a72f';
}

function WhoisView({result, onCopy}) {
    const summary = result.whoisSummary;
    const whoisInfo = summary?.whois;
    const blocks = whoisBlocks(whoisInfo);

    return (
        <section className="whois-view">
            <div className="summary-strip">
                <Metric label="Consulta" value={summary?.target || '-'} copyValue={summary?.target} onCopy={onCopy} />
                <Metric label="Servidor" value={whoisInfo?.server || '-'} copyValue={whoisInfo?.server} onCopy={onCopy} />
                <Metric label="ASN" value={whoisInfo?.asn || '-'} copyValue={whoisInfo?.asn} onCopy={onCopy} />
                <Metric label="Pais" value={whoisInfo?.country || '-'} copyValue={whoisInfo?.country} onCopy={onCopy} />
                <Metric label="Organizacao" value={whoisInfo?.organization || '-'} copyValue={whoisInfo?.organization} onCopy={onCopy} className="whois-metric" />
                <Metric label={blocks.length > 1 ? 'Blocos' : 'Bloco'} value={formatBlocks(blocks)} copyValue={blocks.join('\n')} onCopy={onCopy} className="whois-metric" />
            </div>

            <section className="whois-raw-panel">
                <h2>Resposta WHOIS</h2>
                <pre>{whoisInfo?.raw || '-'}</pre>
            </section>
        </section>
    );
}

function ResizableHeader({label, index, onResize}) {
    return (
        <th>
            <span>{label}</span>
            <span className="resize-handle" onMouseDown={(event) => onResize(index, event)} />
        </th>
    );
}

function WhoisInlineCard({whois}) {
    return (
        <div className="whois-inline-card">
            <span>WHOIS</span>
            <strong>{formatWhoisCard(whois)}</strong>
        </div>
    );
}

function Metric({label, value, className = '', copyValue = '', onCopy}) {
    function copyMetric() {
        if (!copyValue || copyValue === '-') {
            return;
        }

        onCopy?.(copyValue);
    }

    return (
        <div className={`metric ${copyValue && copyValue !== '-' ? 'copy-card' : ''} ${className}`} onClick={copyMetric} title={copyValue && copyValue !== '-' ? 'Clique para copiar' : undefined}>
            <span>{label}</span>
            <strong>{value}</strong>
        </div>
    );
}

function Toast({message, closing, onClose}) {
    return (
        <div className={`toast ${closing ? 'closing' : ''}`} role="status" aria-live="polite">
            <span>{message}</span>
            <button type="button" onClick={onClose} aria-label="Fechar notificacao">x</button>
        </div>
    );
}

function LatencyChart({points = [], loss = 0, chartPointLimit = 60, warnMs = 30, redMs = 50}) {
    const [hover, setHover] = useState(null);
    const [chartWidth, setChartWidth] = useState(900);
    const scrollRef = useRef(null);
    const followEnd = useRef(true);
    const height = 104;
    const padding = 8;
    const maxVisiblePoints = Math.max(1, Number(chartPointLimit) || 60);
    const viewportWidth = Math.max(320, chartWidth);
    const pointSpacing = (viewportWidth - padding * 2) / Math.max(maxVisiblePoints - 1, 1);
    const needsHorizontalScroll = points.length > maxVisiblePoints;
    const width = needsHorizontalScroll ? padding * 2 + Math.max(points.length - 1, 1) * pointSpacing : viewportWidth;
    const renderedWidth = needsHorizontalScroll ? `${width}px` : '100%';
    const warnThreshold = Math.max(1, Number(warnMs) || 30);
    const redThreshold = Math.max(warnThreshold + 1, Number(redMs) || 50);
    const values = points.filter((point) => point.success !== false).map((point) => point.value);
    const max = Math.max(warnThreshold, ...values, 1);
    const innerHeight = height - padding * 2;
    const yFor = (value) => height - padding - (Math.min(value, max) / max) * innerHeight;
    const greenTop = yFor(Math.min(warnThreshold, max));
    const yellowTop = yFor(Math.min(redThreshold, max));
    const pointPositions = points.map((point, index) => ({
        ...point,
        x: padding + index * pointSpacing,
        y: point.success === false ? height - padding : yFor(point.value),
    }));
    const path = pointPositions.reduce((commands, point, index) => {
        if (point.success === false) {
            return commands;
        }

        const previous = pointPositions[index - 1];
        const command = !previous || previous.success === false ? 'M' : 'L';
        return `${commands} ${command} ${point.x} ${point.y}`;
    }, '').trim();

    useEffect(() => {
        const element = scrollRef.current;
        if (!element) {
            return undefined;
        }

        function updateWidth() {
            setChartWidth(Math.max(320, Math.floor(element.clientWidth)));
        }

        updateWidth();
        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', updateWidth);
            return () => window.removeEventListener('resize', updateWidth);
        }

        const observer = new ResizeObserver(updateWidth);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        const element = scrollRef.current;
        if (!element || !followEnd.current) {
            return;
        }

        element.scrollLeft = needsHorizontalScroll ? element.scrollWidth - element.clientWidth : 0;
    }, [points.length, maxVisiblePoints, needsHorizontalScroll, chartWidth]);

    function updateFollowEnd(event) {
        const element = event.currentTarget;
        followEnd.current = element.scrollLeft + element.clientWidth >= element.scrollWidth - 8;
    }

    function showNearestPointTooltip(event) {
        if (pointPositions.length === 0) {
            return;
        }

        const svg = event.currentTarget;
        const svgBounds = svg.getBoundingClientRect();
        const wrapBounds = svg.closest('.latency-chart-wrap').getBoundingClientRect();
        const svgX = ((event.clientX - svgBounds.left) / svgBounds.width) * width;
        const index = clamp(Math.round((svgX - padding) / pointSpacing), 0, pointPositions.length - 1);
        const point = pointPositions[index];
        const rawX = event.clientX - wrapBounds.left + 12;
        const openLeft = rawX + 220 > wrapBounds.width;
        setHover({
            x: openLeft ? event.clientX - wrapBounds.left - 12 : rawX,
            y: event.clientY - wrapBounds.top + 12,
            label: formatPointTooltip(point),
            openLeft,
            svgX: point.x,
        });
    }

    return (
        <div className="latency-chart-wrap">
            <div className="latency-chart-scroll" ref={scrollRef} onScroll={updateFollowEnd}>
                <svg className="latency-chart" style={{width: renderedWidth}} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Grafico de latencia" onMouseMove={showNearestPointTooltip} onMouseLeave={() => setHover(null)}>
                    <rect className="band good-band" x="0" y={greenTop} width={width} height={height - padding - greenTop} />
                    {max > warnThreshold && <rect className="band warn-band" x="0" y={yellowTop} width={width} height={greenTop - yellowTop} />}
                    {max > redThreshold && <rect className="band bad-band" x="0" y={padding} width={width} height={yellowTop - padding} />}
                    <line className="axis" x1="0" y1={height - padding} x2={width} y2={height - padding} />
                    {path && <path className="latency-line" d={path} />}
                    {pointPositions.map((point, index) => (
                        point.success === false ? (
                            <line key={index} className="loss-marker" x1={point.x} y1={padding + 4} x2={point.x} y2={height - padding - 2} />
                        ) : (
                            <circle key={index} className="latency-point" cx={point.x} cy={point.y} r="3" />
                        )
                    ))}
                    {hover && <line className="crosshair-line" x1={hover.svgX} y1="0" x2={hover.svgX} y2={height} />}
                    {loss > 0 && <text className="loss-label" x={width - 8} y="14" textAnchor="end">{loss.toFixed(1)}% loss</text>}
                    <text className="scale-label" x="8" y="14">0-{max}ms</text>
                </svg>
            </div>
            {hover && <div className={`chart-tooltip ${hover.openLeft ? 'open-left' : ''}`} style={{left: `${hover.x}px`, top: `${hover.y}px`}}>{hover.label}</div>}
        </div>
    );
}

function attachMTRPointTimes(summary, currentTimes) {
    const now = new Date().toISOString();
    const times = {...currentTimes};
    const enrichedSummary = {
        ...summary,
        hops: attachHopPointTimes(summary.hops || [], 'all', times, now),
        current_hops: attachHopPointTimes(summary.current_hops || [], 'current', times, now),
        routes: (summary.routes || []).map((route) => ({
            ...route,
            hops: attachHopPointTimes(route.hops || [], `route:${route.id}`, times, now),
        })),
    };

    return {summary: enrichedSummary, times};
}

function mergeMTRSummary(previous, next) {
    if (!previous) {
        return {
            ...next,
            hops: next.hops || [],
            current_hops: next.current_hops || [],
            routes: next.routes || [],
        };
    }

    return {
        ...previous,
        ...next,
        hops: next.hops?.length ? next.hops : previous.hops || [],
        current_hops: next.current_hops?.length ? next.current_hops : (next.hops?.length || next.routes?.length ? [] : previous.current_hops || []),
        routes: next.routes?.length ? next.routes : previous.routes || [],
    };
}

function attachHopPointTimes(hops, prefix, times, now) {
    return hops.map((hop) => {
        const values = hop.samples || hop.rtt_ms || [];
        const key = `${prefix}:${hop.number}`;
        const previous = Array.isArray(times[key]) ? times[key] : [];
        const pointTimes = values.map((value, index) => {
            if (value?.time) {
                return value.time;
            }
            const roundKey = value?.round ? `${key}:round:${value.round}` : `${key}:idx:${index}`;
            const currentRoundKey = value?.round ? `current:${hop.number}:round:${value.round}` : '';
            const allRoundKey = value?.round ? `all:${hop.number}:round:${value.round}` : '';
            const pointTime = times[roundKey] || times[currentRoundKey] || times[allRoundKey] || previous[index] || now;
            times[roundKey] = pointTime;
            return pointTime;
        });
        times[key] = pointTimes;
        return {...hop, point_times: pointTimes};
    });
}

function buildHopChartPoints(hop) {
    if (hop.samples?.length) {
        return hop.samples.map((sample, index) => ({
            value: sample.rtt_ms,
            time: hop.point_times?.[index],
            success: sample.success,
            error: sample.error_msg,
        }));
    }

    return (hop.rtt_ms || []).map((value, index) => ({
        value,
        time: hop.point_times?.[index],
        success: true,
    }));
}

function mergeLiveMTRHops(baseHops, liveHops) {
    if (!liveHops?.length) {
        return baseHops || [];
    }
    if (!baseHops?.length) {
        return liveHops;
    }

    const maxBaseHop = Math.max(...baseHops.map((hop) => hop.number || 0));
    const liveByNumber = new Map(liveHops.map((hop) => [hop.number, hop]));

    return baseHops.map((hop) => {
        const liveHop = liveByNumber.get(hop.number);
        if (!liveHop || hop.number > maxBaseHop) {
            return hop;
        }

        const baseSamples = hop.samples || [];
        const knownRounds = new Set(baseSamples.map((sample) => sample.round));
        const liveSamples = (liveHop.samples || []).filter((sample) => !knownRounds.has(sample.round));
        if (liveSamples.length === 0) {
            return hop;
        }

        const samples = [...baseSamples, ...liveSamples];
        const pointTimes = [
            ...(hop.point_times || []),
            ...(liveHop.point_times || []).slice(0, liveSamples.length),
        ];
        return rebuildHopFromSamples({...hop, samples, point_times: pointTimes});
    });
}

function rebuildHopFromSamples(hop) {
    const samples = hop.samples || [];
    const rtts = samples.filter((sample) => sample.success).map((sample) => sample.rtt_ms || 0);
    const sent = samples.length;
    const received = rtts.length;
    const loss = sent > 0 ? ((sent - received) / sent) * 100 : 0;
    const best = rtts.length > 0 ? Math.min(...rtts) : 0;
    const worst = rtts.length > 0 ? Math.max(...rtts) : 0;
    const avg = rtts.length > 0 ? sum(rtts) / rtts.length : 0;
    const jitter = rtts.length > 1
        ? rtts.slice(1).reduce((total, rtt, index) => total + Math.abs(rtt - rtts[index]), 0) / (rtts.length - 1)
        : 0;
    const lastSuccess = [...samples].reverse().find((sample) => sample.success);

    return {
        ...hop,
        sent,
        received,
        loss,
        last_rtt_ms: lastSuccess?.rtt_ms || 0,
        best_rtt_ms: best,
        worst_rtt_ms: worst,
        avg_rtt_ms: avg,
        jitter_ms: jitter,
        rtt_ms: rtts,
    };
}

function formatPointTooltip(point) {
    const time = formatPointTime(point.time);
    if (point.success === false) {
        return `${time} - perda de pacote${point.error ? ` (${point.error})` : ''}`;
    }

    return `${time} - ${point.value}ms`;
}

function formatPointTime(value) {
    if (!value) {
        return 'sem horario';
    }

    return new Date(value).toLocaleTimeString();
}

function formatWhois(whois) {
    const blocks = whoisBlocks(whois);
    return [whois.asn, whois.organization, whois.country, blocks.join(', ')].filter(Boolean).join(' | ') || '-';
}

function formatWhoisCard(whois) {
    if (!whois) {
        return '-';
    }

    const firstLine = [whois.asn, whois.country].filter(Boolean).join(' | ') || whois.organization || '-';
    const blocks = whoisBlocks(whois);
    return (
        <>
            {firstLine}
            {whois.organization && whois.organization !== firstLine && <><br />{whois.organization}</>}
            {blocks.length > 0 && <><br />{blocks.length > 1 ? `${blocks.length} blocos` : blocks[0]}</>}
        </>
    );
}

function whoisBlocks(whois) {
    if (!whois) {
        return [];
    }

    const values = Array.isArray(whois.blocks) && whois.blocks.length > 0 ? whois.blocks : [whois.block];
    return values.filter(Boolean);
}

function formatBlocks(blocks) {
    if (!blocks.length) {
        return '-';
    }

    return blocks.map((block) => <span className="block-line" key={block}>{block}</span>);
}

function buildExportPayload(mode, result) {
    if (mode === 'ping') {
        const summary = result.pingSummary || buildLivePingSummary(result.pingStart, result.pingLines);
        if (!summary && result.pingLines.length === 0) {
            return null;
        }

        return {
            type: 'ping',
            exportedAt: new Date().toISOString(),
            summary,
            results: result.pingLines,
        };
    }

    if (mode === 'whois') {
        if (!result.whoisSummary) {
            return null;
        }

        return {
            type: 'whois',
            exportedAt: new Date().toISOString(),
            summary: result.whoisSummary,
        };
    }

    if (!result.mtrSummary) {
        return null;
    }

    return {
        type: 'mtr',
        exportedAt: new Date().toISOString(),
        summary: result.mtrSummary,
    };
}

function formatTextExport(payload) {
    const lines = [
        `GoMTR - L1 Sistemas export`,
        `Tipo: ${payload.type}`,
        `Exportado em: ${payload.exportedAt}`,
        '',
    ];

    if (payload.type === 'ping') {
        const summary = payload.summary || {};
        lines.push(`Alvo: ${summary.target || '-'}`);
        lines.push(`IP: ${summary.ip || '-'}`);
        lines.push(`Enviados: ${summary.sent || 0}`);
        lines.push(`Recebidos: ${summary.received || 0}`);
        lines.push(`Perda: ${(summary.loss || 0).toFixed(1)}%`);
        lines.push(`Media: ${(summary.avg_rtt_ms || 0).toFixed(1)}ms`);
        lines.push('');
        lines.push('Seq\tIP\tRTT\tStatus');
        payload.results.forEach((line) => lines.push(`${line.seq}\t${line.ip}\t${line.success ? `${line.rtt_ms}ms` : '-'}\t${line.success ? 'ok' : line.error_msg || 'erro'}`));
        return lines.join('\n');
    }

    if (payload.type === 'whois') {
        const summary = payload.summary || {};
        const whoisInfo = summary.whois || {};
        lines.push(`Consulta: ${summary.target || '-'}`);
        lines.push(`Servidor: ${whoisInfo.server || '-'}`);
        lines.push(`ASN: ${whoisInfo.asn || '-'}`);
        lines.push(`Organizacao: ${whoisInfo.organization || '-'}`);
        lines.push(`Pais: ${whoisInfo.country || '-'}`);
        lines.push(`Blocos: ${whoisBlocks(whoisInfo).join(', ') || '-'}`);
        lines.push('');
        lines.push('Resposta WHOIS');
        lines.push(whoisInfo.raw || '-');
        return lines.join('\n');
    }

    lines.push(`Alvo: ${payload.summary.target}`);
    lines.push(`IP: ${payload.summary.ip}`);

    const routes = payload.summary.routes || [];
    if (routes.length > 0) {
        routes.forEach((route) => {
            lines.push('');
            lines.push(`Rota ${route.id}${route.current ? ' (atual)' : ''} - rounds ${route.first_round} a ${route.last_round}`);
            lines.push('');
            lines.push('Hops');
            route.hops.forEach((hop) => {
                lines.push(`${hop.number}: ${hop.hostname ? `${hop.hostname} (${hop.ip})` : hop.ip || '*'}`);
            });
            lines.push('');
            lines.push('Resultados');
            appendMTRResultRows(lines, route.hops);
        });
        return lines.join('\n');
    }

    lines.push('');
    lines.push('Hops');
    payload.summary.hops.forEach((hop) => {
        lines.push(`${hop.number}: ${hop.hostname ? `${hop.hostname} (${hop.ip})` : hop.ip || '*'}`);
    });

    lines.push('');
    lines.push('Resultados');
    appendMTRResultRows(lines, payload.summary.hops);

    return lines.join('\n');
}

function appendMTRResultRows(lines, hops) {
    lines.push(formatColumns(['Hop', 'Sent', 'Recv', 'Loss', 'Last', 'Best', 'Avg', 'Worst', 'Jitter', 'WHOIS'], [5, 7, 7, 8, 8, 8, 9, 9, 9, 24]));
    hops.forEach((hop) => {
        lines.push(formatColumns([
            hop.number,
            hop.sent,
            hop.received,
            `${hop.loss.toFixed(1)}%`,
            `${hop.last_rtt_ms}ms`,
            `${hop.best_rtt_ms}ms`,
            `${hop.avg_rtt_ms.toFixed(1)}ms`,
            `${hop.worst_rtt_ms}ms`,
            `${hop.jitter_ms.toFixed(1)}ms`,
            hop.whois ? formatWhois(hop.whois) : '-',
        ], [5, 7, 7, 8, 8, 8, 9, 9, 9, 24]));
    });
}

function buildRouteMapSvgMarkup(hops, targetIP, chartConfig, colorMode, labels) {
    const graph = buildRouteGraph(hops, targetIP, chartConfig, colorMode);
    const edges = graph.edges
        .map((edge) => `<path class="route-edge" d="${escapeHtml(edge.path)}"></path>`)
        .join('');
    const nodes = graph.nodes
        .map((node) => {
            const topLabels = nodeLabelLines(node, labels, 'top');
            const bottomLabels = nodeLabelLines(node, labels, 'bottom');
            return `<g class="route-node-group">${routeNodeShapeMarkup(node)}${routeNodeTextMarkup(node, topLabels, 'route-node-label route-node-label-top', node.y - 22)}${routeNodeTextMarkup(node, bottomLabels, 'route-node-label', node.y + 28)}</g>`;
        })
        .join('');

    return `<svg class="route-node-svg" xmlns="http://www.w3.org/2000/svg" width="${graph.width}" height="${graph.height}" viewBox="0 0 ${graph.width} ${graph.height}" role="img" aria-label="Mapa da rota">${edges}${nodes}</svg>`;
}

function routeNodeShapeMarkup(node) {
    if (node.kind === 'source') {
        return `<rect class="route-node route-node-source" x="${node.x - 11}" y="${node.y - 11}" width="22" height="22" rx="5" fill="${escapeHtml(node.color)}"></rect>`;
    }

    if (node.kind === 'target') {
        return `<circle class="route-node route-node-target-ring" cx="${node.x}" cy="${node.y}" r="13" fill="transparent"></circle><circle class="route-node route-node-target" cx="${node.x}" cy="${node.y}" r="9" fill="${escapeHtml(node.color)}"></circle>`;
    }

    return `<circle class="route-node" cx="${node.x}" cy="${node.y}" r="10" fill="${escapeHtml(node.color)}"></circle>`;
}

function routeNodeTextMarkup(node, lines, className, y) {
    if (!lines.length) {
        return '';
    }

    const tspans = lines
        .map((line, index) => `<tspan x="${node.x}" dy="${index === 0 ? 0 : 12}">${escapeHtml(line)}</tspan>`)
        .join('');
    return `<text class="${className}" x="${node.x}" y="${y}" text-anchor="middle">${tspans}</text>`;
}

function buildLatencyChartsExportMarkup(hops, chartConfig) {
    const chartHops = (hops || []).filter((hop) => (hop.samples?.length || hop.rtt_ms?.length || 0) > 0);
    if (!chartHops.length) {
        return '';
    }

    const cards = chartHops
        .map((hop) => {
            const title = `Hop ${hop.number} ${hop.hostname || hop.ip || '*'}`;
            return `<article class="latency-export-card"><h2>${escapeHtml(title)}</h2><div class="latency-export-scroll">${buildLatencyChartSvgMarkup(hop, chartConfig)}</div></article>`;
        })
        .join('');

    return `<section class="latency-export"><h1>Gráficos de latência por hop</h1>${cards}</section>`;
}

function buildLatencyChartSvgMarkup(hop, chartConfig) {
    const points = buildHopChartPoints(hop);
    const height = 120;
    const padding = 12;
    const pointSpacing = 16;
    const width = Math.max(980, padding * 2 + Math.max(points.length - 1, 1) * pointSpacing);
    const warnThreshold = Math.max(1, Number(chartConfig?.warnMs) || 30);
    const redThreshold = Math.max(warnThreshold + 1, Number(chartConfig?.redMs) || 50);
    const values = points.filter((point) => point.success !== false).map((point) => Number(point.value) || 0);
    const max = Math.max(warnThreshold, ...values, 1);
    const innerHeight = height - padding * 2;
    const yFor = (value) => height - padding - (Math.min(value, max) / max) * innerHeight;
    const greenTop = yFor(Math.min(warnThreshold, max));
    const yellowTop = yFor(Math.min(redThreshold, max));
    const positions = points.map((point, index) => ({
        ...point,
        x: padding + index * pointSpacing,
        y: point.success === false ? height - padding : yFor(point.value),
    }));
    const path = positions.reduce((commands, point, index) => {
        if (point.success === false) {
            return commands;
        }

        const previous = positions[index - 1];
        const command = !previous || previous.success === false ? 'M' : 'L';
        return `${commands} ${command} ${point.x} ${point.y}`;
    }, '').trim();
    const markers = positions
        .map((point, index) => {
            if (point.success === false) {
                return `<line class="latency-export-loss" x1="${point.x}" y1="${padding + 4}" x2="${point.x}" y2="${height - padding - 2}"></line>`;
            }
            return `<circle class="latency-export-point" cx="${point.x}" cy="${point.y}" r="2.7"><title>${escapeHtml(formatPointTooltip(point))}</title></circle>`;
        })
        .join('');
    const lossLabel = hop.loss > 0 ? `<text class="latency-export-loss-label" x="${width - 10}" y="16" text-anchor="end">${Number(hop.loss).toFixed(1)}% loss</text>` : '';

    return `<svg class="latency-export-chart" xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Gráfico de latência do hop ${escapeHtml(hop.number)}">
        <rect class="latency-export-band latency-export-good" x="0" y="${greenTop}" width="${width}" height="${height - padding - greenTop}"></rect>
        ${max > warnThreshold ? `<rect class="latency-export-band latency-export-warn" x="0" y="${yellowTop}" width="${width}" height="${greenTop - yellowTop}"></rect>` : ''}
        ${max > redThreshold ? `<rect class="latency-export-band latency-export-bad" x="0" y="${padding}" width="${width}" height="${yellowTop - padding}"></rect>` : ''}
        <line class="latency-export-axis" x1="0" y1="${height - padding}" x2="${width}" y2="${height - padding}"></line>
        ${path ? `<path class="latency-export-line" d="${path}"></path>` : ''}
        ${markers}
        ${lossLabel}
        <text class="latency-export-scale" x="10" y="16">0-${max}ms</text>
    </svg>`;
}

function formatRouteMapExport(svgMarkup, textExport, chartsMarkup = '') {
    return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>GoMTR - L1 Sistemas - Mapa da rota</title>
<style>
    :root { color: #111827; background: #ffffff; font-family: Arial, sans-serif; }
    body { margin: 24px; }
    h1 { margin: 0 0 16px; font-size: 20px; }
    .map { padding: 16px; border: 1px solid #d7dde3; border-radius: 8px; overflow: auto; }
    svg { display: block; min-width: 100%; height: auto; }
    .route-edge { fill: none; stroke: #7f8c99; stroke-width: 5; stroke-linecap: round; opacity: 0.68; }
    .route-node { stroke: #ffffff; stroke-width: 2; filter: drop-shadow(0 1px 1px rgba(23, 31, 39, 0.18)); }
    .route-node-source { stroke: #ffffff; stroke-width: 2; }
    .route-node-target-ring { stroke: #2d7fd3; stroke-width: 3; filter: drop-shadow(0 1px 1px rgba(23, 31, 39, 0.18)); }
    .route-node-label { fill: #4e5964; font-size: 11px; font-weight: 700; pointer-events: none; }
    .route-node-label-top { fill: #66717d; font-size: 10px; font-weight: 600; }
    pre { margin-top: 22px; padding: 16px; border: 1px solid #d7dde3; border-radius: 8px; white-space: pre-wrap; font: 13px/1.35 Consolas, "Courier New", monospace; }
    .latency-export { margin-top: 28px; }
    .latency-export h1 { margin-bottom: 14px; }
    .latency-export-card { margin: 14px 0; padding: 12px; border: 1px solid #d7dde3; border-radius: 8px; }
    .latency-export-card h2 { margin: 0 0 8px; font-size: 15px; }
    .latency-export-scroll { overflow-x: auto; }
    .latency-export-chart { display: block; min-width: 100%; background: #ffffff; }
    .latency-export-band { opacity: 0.72; }
    .latency-export-good { fill: #e9f7f0; }
    .latency-export-warn { fill: #fff5d8; }
    .latency-export-bad { fill: #fde5e7; }
    .latency-export-axis { stroke: #a6b1bd; stroke-width: 1.3; }
    .latency-export-line { fill: none; stroke: #1d67ad; stroke-width: 2; }
    .latency-export-point { fill: #e44444; stroke: #ffffff; stroke-width: 1.3; }
    .latency-export-loss { stroke: #e32727; stroke-width: 3; }
    .latency-export-scale, .latency-export-loss-label { fill: #5f6b77; font-size: 11px; }
</style>
</head>
<body>
<h1>GoMTR - L1 Sistemas - Mapa da rota</h1>
<div class="map">${svgMarkup}</div>
<pre>${escapeHtml(textExport)}</pre>
${chartsMarkup}
</body>
</html>`;
}

function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function formatColumns(values, widths) {
    return values.map((value, index) => String(value).padEnd(widths[index] || 8)).join(' ');
}

function buildLivePingSummary(start, lines) {
    if (!start) {
        return null;
    }

    const rtts = lines.filter((line) => line.success).map((line) => line.rtt_ms);
    const sent = lines.length;
    const received = rtts.length;
    const loss = sent > 0 ? ((sent - received) / sent) * 100 : 0;
    const avg = received > 0 ? rtts.reduce((total, rtt) => total + rtt, 0) / received : 0;
    const min = received > 0 ? Math.min(...rtts) : 0;
    const max = received > 0 ? Math.max(...rtts) : 0;
    const jitter = rtts.length > 1
        ? rtts.slice(1).reduce((total, rtt, index) => total + Math.abs(rtt - rtts[index]), 0) / (rtts.length - 1)
        : 0;

    return {
        ...start,
        sent,
        received,
        loss,
        min_rtt_ms: min,
        max_rtt_ms: max,
        avg_rtt_ms: avg,
        jitter_ms: jitter,
    };
}

function sum(values) {
    return values.reduce((total, value) => total + value, 0);
}

function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
}

export default App;
