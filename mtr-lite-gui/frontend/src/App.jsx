import {useEffect, useMemo, useRef, useState} from 'react';
import './App.css';
import logoImage from './assets/images/logo.png';
import {ExportResult, RunMTR, RunPing, RunWhois, Stop} from '../wailsjs/go/main/App';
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
    whoisSummary: null,
};

function App() {
    const [mode, setMode] = useState('mtr');
    const [target, setTarget] = useState('8.8.8.8');
    const [count, setCount] = useState(4);
    const [continuous, setContinuous] = useState(true);
    const [intervalMs, setIntervalMs] = useState(1000);
    const [maxHops, setMaxHops] = useState(30);
    const [chartPointLimit, setChartPointLimit] = useState(60);
    const [warnMs, setWarnMs] = useState(30);
    const [redMs, setRedMs] = useState(50);
    const [chartMenuOpen, setChartMenuOpen] = useState(false);
    const [exportMenuOpen, setExportMenuOpen] = useState(false);
    const [darkMode, setDarkMode] = useState(false);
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

    useEffect(() => {
        const handlers = [
            EventsOn('ping:start', (summary) => setResult((current) => ({...current, pingStart: summary}))),
            EventsOn('ping:line', (line) => setResult((current) => ({...current, pingLines: [...current.pingLines, {...line, recordedAt: new Date().toISOString()}]}))),
            EventsOn('ping:summary', (summary) => setResult((current) => ({...current, pingSummary: summary}))),
            EventsOn('mtr:summary', (summary) => {
                setMtrPointTimes((currentTimes) => {
                    const enriched = attachMTRPointTimes(summary, currentTimes);
                    setResult((current) => ({...current, mtrSummary: enriched.summary}));
                    return enriched.times;
                });
            }),
            EventsOn('mtr:done', (summary) => {
                setMtrPointTimes((currentTimes) => {
                    const enriched = attachMTRPointTimes(summary, currentTimes);
                    setResult((current) => ({...current, mtrSummary: enriched.summary}));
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
            ['ping:start', 'ping:line', 'ping:summary', 'mtr:summary', 'mtr:done'].forEach(EventsOff);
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

    const request = useMemo(() => ({
        target,
        count: continuous ? 0 : Number(count),
        continuous,
        intervalMs: Number(intervalMs),
        ipv4Only,
        ipv6Only,
        ptr,
        whois,
        whoisServer,
        maxHops: Number(maxHops),
        probes: Number(probes),
    }), [target, count, continuous, intervalMs, ipv4Only, ipv6Only, ptr, whois, whoisServer, maxHops, probes]);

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
                setResult((current) => ({...current, status: 'done', mtrSummary: enriched.summary}));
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

    function submitRunShortcut(event) {
        if (event.key !== 'Enter') {
            return;
        }

        event.preventDefault();
        if (running || result.status === 'stopping') {
            stop();
            return;
        }

        run();
    }

    async function exportResult(format) {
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
                    <button className="logo-link" onClick={() => BrowserOpenURL('https://linktr.ee/l1consultoria')} title="Abrir L1 Consultoria">
                        <img src={logoImage} alt="L1 Consultoria" />
                    </button>
                </div>

                <div className="target-control">
                    <input id="target" aria-label="Destino" placeholder="Destino" value={target} onChange={(event) => setTarget(event.target.value)} onKeyDown={submitRunShortcut} />
                </div>

                <div className="segmented" aria-label="Modo">
                    {modes.map((item) => (
                        <button key={item.id} className={mode === item.id ? 'active' : ''} onClick={() => changeMode(item.id)}>
                            {item.label}
                        </button>
                    ))}
                </div>

                <button className={running || result.status === 'stopping' ? 'stop-button' : 'run-button'} onClick={running || result.status === 'stopping' ? stop : run}>
                    {running ? 'Parar' : result.status === 'stopping' ? 'Parando' : 'Iniciar'}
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
                <NumberField label="Intervalo ms" value={intervalMs} min={50} onChange={setIntervalMs} />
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
                {mode === 'mtr' && <MTRView result={result} widths={mtrWidths} chartConfig={{chartPointLimit, warnMs, redMs}} onResize={(index, event) => resizeColumn(mtrWidths, setMtrWidths, index, event)} onCopy={copyValue} />}
                {mode === 'whois' && <WhoisView result={result} onCopy={copyValue} />}
            </section>
        </main>
    );
}

function NumberField({label, value, onChange, min, disabled}) {
    return (
        <label className="number-field">
            <span>{label}</span>
            <input
                type="number"
                min={min}
                value={value}
                disabled={disabled}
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

function MTRView({result, widths, chartConfig, onResize, onCopy}) {
    const hops = result.mtrSummary?.hops || [];

    return (
        <>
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
        </>
    );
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
        hops: (summary.hops || []).map((hop) => {
            const values = hop.samples || hop.rtt_ms || [];
            const previous = times[hop.number] || [];
            const pointTimes = values.map((_, index) => previous[index] || now);
            times[hop.number] = pointTimes;
            return {...hop, point_times: pointTimes};
        }),
    };

    return {summary: enrichedSummary, times};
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
        `L1 GoMTR export`,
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
    lines.push('');
    lines.push('Hops');
    payload.summary.hops.forEach((hop) => {
        lines.push(`${hop.number}: ${hop.hostname ? `${hop.hostname} (${hop.ip})` : hop.ip || '*'}`);
    });

    lines.push('');
    lines.push('Resultados');
    lines.push(formatColumns(['Hop', 'Sent', 'Recv', 'Loss', 'Last', 'Best', 'Avg', 'Worst', 'Jitter', 'WHOIS'], [5, 7, 7, 8, 8, 8, 9, 9, 9, 24]));
    payload.summary.hops.forEach((hop) => {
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

    return lines.join('\n');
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
