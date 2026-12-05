/* SeekerLens Web Companion — talks ONLY to the same-origin SeekerLens proxy (no API keys in browser). */
(() => {
  'use strict';

  const VERDICT_COLORS = { LOW: '#14F195', MODERATE: '#F5B014', HIGH: '#FF7A1A', EXTREME: '#FF3B5C' };
  const STATUS_META = {
    pass: { icon: '✓', color: '#14F195' },
    warn: { icon: '⚠', color: '#F5B014' },
    fail: { icon: '✕', color: '#FF3B5C' },
    unknown: { icon: '?', color: '#8B98B8' },
    info: { icon: 'ℹ', color: '#4DA3FF' },
  };

  const els = {
    modeBadge: document.getElementById('mode-badge'),
    phoneMode: document.getElementById('phone-mode'),
    form: document.getElementById('scan-form'),
    input: document.getElementById('scan-input'),
    pasteBtn: document.getElementById('paste-btn'),
    submitBtn: document.getElementById('scan-submit'),
    errorBox: document.getElementById('error-box'),
    chips: document.getElementById('demo-chips'),
    phoneContent: document.getElementById('phone-content'),
    phoneBottom: document.getElementById('phone-bottom'),
    handoffCard: document.getElementById('handoff-card'),
    handoffQr: document.getElementById('handoff-qr'),
    deepLinkText: document.getElementById('deep-link-text'),
    deepLinkAnchor: document.getElementById('deep-link-anchor'),
    endpointsList: document.getElementById('endpoints-list'),
    copyJsonBtn: document.getElementById('copy-json-btn'),
    rawApiLink: document.getElementById('raw-api-link'),
    rawJson: document.getElementById('raw-json'),
    clock: document.getElementById('clock'),
  };

  let currentReport = null;
  let activeTab = 'checks';
  let requestSeq = 0;

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shortAddr(addr, n = 5) {
    if (!addr) return '—';
    return addr.length <= n * 2 + 3 ? addr : `${addr.slice(0, n)}…${addr.slice(-n)}`;
  }

  function fmtCompact(v) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    const abs = Math.abs(n);
    if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
    return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  function fmtUsd(v) {
    return v === null || v === undefined ? '—' : `$${fmtCompact(v)}`;
  }

  function fmtPrice(v) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    if (n >= 1) return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
    if (n >= 0.01) return `$${n.toFixed(4)}`;
    if (n === 0) return '$0.00';
    return `$${n.toPrecision(3)}`;
  }

  function fmtPct(v, signed = false) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    return `${signed && n > 0 ? '+' : ''}${n.toFixed(2)}%`;
  }

  function fmtAge(hours) {
    if (hours === null || hours === undefined || !Number.isFinite(Number(hours))) return 'Unknown';
    const h = Number(hours);
    if (h < 1 / 60) return 'Just now';
    if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
    if (h < 24) return `${h.toFixed(1)}h`;
    if (h < 24 * 30) return `${Math.floor(h / 24)}d`;
    if (h < 24 * 365) return `${Math.floor(h / (24 * 30))}mo`;
    return `${(h / (24 * 365)).toFixed(1)}y`;
  }

  function verdictBg(v) {
    const c = VERDICT_COLORS[v] || '#8B98B8';
    return `${c}1F`;
  }

  function setClock() {
    const d = new Date();
    els.clock.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  setClock();
  setInterval(setClock, 30_000);

  async function api(path, options = {}) {
    const res = await fetch(path, {
      ...options,
      headers: { accept: 'application/json', ...(options.body ? { 'content-type': 'application/json' } : {}) },
    });
    let body = null;
    try {
      body = await res.json();
    } catch {
      throw new Error(`Proxy returned non-JSON response (HTTP ${res.status}).`);
    }
    if (!res.ok || !body?.success) {
      throw new Error(body?.error?.message || `Request failed (HTTP ${res.status}).`);
    }
    return body.data ?? body;
  }

  function showError(message) {
    els.errorBox.textContent = message;
    els.errorBox.hidden = !message;
  }

  async function loadHealth() {
    try {
      const res = await fetch('/api/health', { headers: { accept: 'application/json' } });
      const h = await res.json();
      const live = h.mode === 'live';
      els.modeBadge.className = `mode-badge ${live ? 'live' : 'demo'}`;
      els.modeBadge.textContent = live
        ? `● LIVE · CoinGecko ${h.coingeckoPlan.toUpperCase()}`
        : h.mode === 'demo'
          ? '● DEMO · Labelled fixtures'
          : '● UNCONFIGURED';
      els.phoneMode.textContent = live ? 'LIVE · COINGECKO' : 'DEMO · FIXTURES';
    } catch {
      els.modeBadge.textContent = '● PROXY ERROR';
    }
  }

  async function loadDemos() {
    try {
      const demos = await api('/api/demo-tokens');
      els.chips.innerHTML = demos
        .map((d) => {
          const color =
            d.expected === 'LOW' || d.expected === 'ISSUER'
              ? VERDICT_COLORS.LOW
              : d.expected === 'HIGH'
                ? VERDICT_COLORS.HIGH
                : VERDICT_COLORS.EXTREME;
          return `<button type="button" class="chip" data-mint="${esc(d.mint)}"><span class="dot" style="background:${color}"></span>${esc(d.label)}</button>`;
        })
        .join('');
    } catch {
      els.chips.innerHTML = `<button type="button" class="chip" data-mint="DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"><span class="dot" style="background:#14F195"></span>BONK</button>`;
    }
  }

  function setLoading(loading) {
    els.submitBtn.disabled = loading;
    els.submitBtn.innerHTML = loading
      ? '<span class="btn-icon">◌</span> Analyzing onchain signals…'
      : '<span class="btn-icon">◈</span> Compute Rug Risk Score';
    if (loading) {
      els.phoneBottom.hidden = true;
      els.phoneContent.innerHTML = `
        <div class="loading-state">
          <div class="spinner"></div>
          <div class="loading-title">Computing rug risk score</div>
          <div class="loading-sub">
            Fetching CoinGecko token reserves, top pools, holder distribution &amp; honeypot flags,<br/>
            then cross-checking SPL mint authorities on Solana mainnet RPC…
          </div>
        </div>`;
    }
  }

  function gaugeSvg(score, color) {
    const size = 156;
    const sw = 12;
    const r = (size - sw) / 2;
    const c = 2 * Math.PI * r;
    const track = c * 0.75;
    const prog = Math.max(score > 0 ? 3 : 0, (Math.min(100, Math.max(0, score)) / 100) * track);
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <defs>
          <linearGradient id="gGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#9945FF"/>
            <stop offset="100%" stop-color="${color}"/>
          </linearGradient>
        </defs>
        <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="#1E2A44" stroke-width="${sw}"
          stroke-linecap="round" stroke-dasharray="${track} ${c}" transform="rotate(135 ${size / 2} ${size / 2})"/>
        ${
          score > 0
            ? `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="url(#gGrad)" stroke-width="${sw}"
               stroke-linecap="round" stroke-dasharray="${prog} ${c}" transform="rotate(135 ${size / 2} ${size / 2})"/>`
            : ''
        }
      </svg>`;
  }

  function metricTile(label, value, sub = '', color = '') {
    return `<div class="metric">
      <div class="metric-label">${esc(label)}</div>
      <div class="metric-val" ${color ? `style="color:${color}"` : ''}>${esc(value)}</div>
      ${sub ? `<div class="metric-sub">${esc(sub)}</div>` : ''}
    </div>`;
  }

  function renderChecks(risk) {
    return risk.checks
      .map((c) => {
        const meta = STATUS_META[c.status] || STATUS_META.unknown;
        const ptsColor = c.points > 0 ? (c.status === 'warn' ? '#F5B014' : '#FF3B5C') : '#14F195';
        return `<div class="check-item" data-check="${esc(c.id)}">
          <div class="check-top">
            <span class="check-icon" style="color:${meta.color}">${meta.icon}</span>
            <div style="flex:1;min-width:0">
              <div class="check-label">${esc(c.label)}</div>
              <div class="check-summary">${esc(c.summary)}</div>
            </div>
            ${
              c.maxPoints > 0
                ? `<span class="check-pts" style="color:${ptsColor};background:${ptsColor}1A">${c.points > 0 ? `+${c.points}` : '0'}</span>`
                : ''
            }
          </div>
          <div class="check-detail" hidden>
            ${esc(c.detail)}
            <div class="check-source">Source: ${esc(c.source)}</div>
          </div>
        </div>`;
      })
      .join('');
  }

  function renderPools(pools) {
    if (!pools.top.length) return '<p class="muted">No tracked DEX pools returned by CoinGecko.</p>';
    return pools.top
      .map((p, i) => {
        const tot = p.buys24h + p.sells24h;
        const buyPct = tot > 0 ? (p.buys24h / tot) * 100 : 50;
        return `<div class="pool-card">
          <div class="pool-row">
            <div>
              ${i === 0 ? '<div style="font-size:8.5px;color:#C49BFF;font-weight:800;letter-spacing:.6px">DEEPEST POOL</div>' : ''}
              <div class="pool-name">${esc(p.name || 'Pool')}</div>
              <div class="pool-dex">${esc(p.dexName)}</div>
            </div>
            <div class="pool-liq">${esc(fmtUsd(p.liquidityUsd))}<div class="pool-dex">reserves</div></div>
          </div>
          <div class="pool-meta"><span>Age: ${esc(fmtAge(p.ageHours))}</span><span>24h Vol ${esc(fmtUsd(p.volume24hUsd))}</span></div>
          <div class="bs-track"><div class="bs-buy" style="width:${buyPct}%"></div><div class="bs-sell" style="width:${100 - buyPct}%"></div></div>
          <div class="bs-labels"><span style="color:#14F195">${p.buys24h} buys</span><span style="color:#FF3B5C">${p.sells24h} sells</span></div>
        </div>`;
      })
      .join('');
  }

  function renderHolders(security) {
    if (!security.topHolders.length) {
      return `<div class="swap-preview"><h3>Holder breakdown unavailable</h3><p>CoinGecko did not return individual top-holder rows for this mint (common on fresh launches).${
        security.top10Pct !== null
          ? ` Aggregate top-10 distribution bucket: <strong>${security.top10Pct.toFixed(1)}%</strong>.`
          : ''
      } Missing holder data is marked unknown, never assumed safe.</p></div>`;
    }
    return security.topHolders
      .map(
        (h, i) => `<div class="holder-row">
          <span class="muted" style="width:22px">#${i + 1}</span>
          <div style="flex:1;min-width:0">
            <div class="mono">${esc(shortAddr(h.address, 6))}</div>
            ${h.label ? `<div style="color:#C49BFF;font-size:10px">${esc(h.label)}</div>` : ''}
            ${h.excludedFromConcentration ? '<div style="color:#14F195;font-size:9.5px">LP/program · excluded</div>' : ''}
          </div>
          <strong>${h.percentage !== null ? `${h.percentage.toFixed(2)}%` : '—'}</strong>
        </div>`,
      )
      .join('');
  }

  function renderSwapPreview(r) {
    const g = r.risk.tradeGuardrails;
    return `<div class="swap-preview">
      <h3>1-Tap Protected Swap</h3>
      <p>Executed natively on Solana Seeker via Jupiter Swap v1 + Mobile Wallet Adapter (<code>signAndSendTransactions</code>). Web preview shows the enforced guardrails.</p>
      <div class="guard-row"><span>Swap status</span><span style="color:${g.swapAllowed ? '#14F195' : '#FF3B5C'}">${g.swapAllowed ? 'Allowed' : 'HARD-BLOCKED'}</span></div>
      <div class="guard-row"><span>Default slippage</span><span>${(g.recommendedSlippageBps / 100).toFixed(2)}% (Seeker VIP: ${(Math.min(50, g.maxSlippageCapBps) / 100).toFixed(2)}%)</span></div>
      <div class="guard-row"><span>Hard slippage cap</span><span>${(g.maxSlippageCapBps / 100).toFixed(2)}% (VIP 2.00%)</span></div>
      <div class="guard-row"><span>Max price impact</span><span>10.00% circuit breaker</span></div>
      <div class="guard-row"><span>High-risk confirm</span><span>${g.requiresHighRiskConfirm ? 'Required' : 'Not required'}</span></div>
      <div class="guard-row"><span>Seeker VIP perks</span><span>Strict authority guard + veryHigh priority fee</span></div>
      <p style="margin-top:10px">${esc(g.estimatedImpactNote)}</p>
      <a class="btn btn-primary btn-block btn-sm" href="https://github.com/tejaharshith777-glitch/project-/releases/tag/v1.0.0" target="_blank" rel="noopener">Install APK to Sign with Seed Vault ↗</a>
    </div>`;
  }

  function renderReport(r) {
    const { token, market, security, risk, pools } = r;
    const color = VERDICT_COLORS[risk.verdict] || '#8B98B8';
    const symbol = token.symbol || shortAddr(token.address);
    const chgColor = market.priceChange24hPct === null ? '#8B98B8' : market.priceChange24hPct >= 0 ? '#14F195' : '#FF3B5C';
    const blocked = !risk.tradeGuardrails.swapAllowed;

    let tabBody = '';
    if (activeTab === 'checks') tabBody = renderChecks(risk);
    else if (activeTab === 'pools') tabBody = renderPools(pools);
    else if (activeTab === 'holders') tabBody = renderHolders(security);
    else tabBody = renderSwapPreview(r);

    els.phoneContent.innerHTML = `
      ${
        r.isDemoData
          ? `<div class="demo-strip">⚠ <span>${r.usedDemoFallback ? 'Demo fallback' : 'Offline demo fixture'} — set <code>COINGECKO_API_KEY</code> on the proxy for live data.</span></div>`
          : ''
      }
      <div class="token-head">
        <div class="token-avatar">${token.imageUrl ? `<img src="${esc(token.imageUrl)}" alt="" onerror="this.remove()"/>` : esc(symbol.slice(0, 2).toUpperCase())}</div>
        <div style="min-width:0">
          <div class="token-name">${esc(token.name || 'Unknown Token')}</div>
          <div class="token-mint">${esc(shortAddr(token.address, 6))}</div>
        </div>
        <div class="token-price">
          <div class="price-val">${esc(fmtPrice(market.priceUsd))}</div>
          <div class="price-chg" style="color:${chgColor}">${esc(fmtPct(market.priceChange24hPct, true))} 24h</div>
        </div>
      </div>

      <div class="gauge-card">
        <div class="gauge-wrap">
          ${gaugeSvg(risk.riskScore, color)}
          <div class="gauge-center">
            <span class="gauge-label">RUG RISK</span>
            <span class="gauge-score" style="color:${color}">${risk.riskScore}</span>
            <span class="gauge-out">/ 100</span>
          </div>
        </div>
        <div class="verdict-pill" style="color:${color};background:${verdictBg(risk.verdict)}">
          <span class="dot" style="background:${color}"></span>
          ${risk.isReferenceAsset ? 'REFERENCE ASSET' : `${esc(risk.verdict)} RISK`}
        </div>
        <div class="headline">${esc(risk.headline)}</div>
        <div class="gauge-meta">
          <span class="mini-tag">${risk.coveragePct}% signal coverage</span>
          <span class="mini-tag">${r.solanaVerification.verified ? '✓ Solana RPC verified' : 'CoinGecko indexer view'}</span>
          ${r.cached ? '<span class="mini-tag">⚡ cached (&lt;45s TTL)</span>' : ''}
        </div>
      </div>

      ${
        blocked
          ? `<div class="hard-block"><span>✋</span><div><div class="hard-block-title">1-Tap Swaps Hard-Blocked</div><div class="hard-block-sub">Critical sellability or liquidity hazard — SeekerLens refuses to build a swap transaction.</div></div></div>`
          : ''
      }

      <div class="metrics">
        ${metricTile('DEX Liquidity', fmtUsd(market.liquidityUsd), `${pools.count} pools`)}
        ${metricTile('24h Volume', fmtUsd(market.volume24hUsd), `${market.buys24h}B / ${market.sells24h}S`)}
        ${metricTile('FDV', fmtUsd(market.fdvUsd), market.marketCapUsd !== null ? `MCap ${fmtUsd(market.marketCapUsd)}` : '')}
        ${metricTile('GT Score', security.gtScore !== null ? security.gtScore.toFixed(1) : '—', 'GeckoTerminal / 100')}
        ${metricTile('Top 10 Holders', security.top10Pct !== null ? `${security.top10Pct.toFixed(1)}%` : '—', security.holdersCount !== null ? `${fmtCompact(security.holdersCount)} holders` : 'Unknown', security.top10Pct >= 60 ? '#FF3B5C' : '')}
        ${metricTile('Main Pool Age', fmtAge(pools.mainPoolAgeHours), pools.top[0]?.dexName || 'No pool')}
      </div>

      ${!blocked ? `<div class="impact-note">${esc(risk.tradeGuardrails.estimatedImpactNote)}</div>` : ''}

      <div class="phone-tabs" role="tablist">
        ${[
          ['checks', `Checks (${risk.checks.length})`],
          ['pools', `Pools (${pools.top.length})`],
          ['holders', 'Holders'],
          ['swap', 'Swap'],
        ]
          .map(([id, label]) => `<button type="button" role="tab" class="phone-tab ${activeTab === id ? 'active' : ''}" data-tab="${id}">${label}</button>`)
          .join('')}
      </div>

      <div id="tab-body">${tabBody}</div>

      ${
        r.notes.length
          ? `<div class="notes-list"><strong>Data notes</strong><br/>${r.notes.map((n) => `• ${esc(n)}`).join('<br/>')}</div>`
          : ''
      }
      <div style="text-align:center;margin-top:12px;font-size:9.5px;color:#5A6785;line-height:1.5">
        <a href="https://www.geckoterminal.com/solana/tokens/${encodeURIComponent(token.address)}" target="_blank" rel="noopener" style="color:#8B98B8">GeckoTerminal chart ↗</a><br/>
        ${esc(r.attribution)}
      </div>
    `;

    els.phoneBottom.hidden = false;
    const slip = Math.min(risk.tradeGuardrails.recommendedSlippageBps, 200);
    els.phoneBottom.innerHTML = `
      <div class="bottom-row">
        <div class="bottom-slip">Slippage guard<strong>${blocked ? 'Disabled' : `${(slip / 100).toFixed(2)}% · VIP`}</strong></div>
        <button type="button" id="phone-swap-cta" class="btn ${blocked ? 'btn-ghost' : 'btn-primary'}" style="${blocked ? 'color:#FF8FA3;border-color:rgba(255,59,92,.4)' : ''}">
          ${blocked ? '✕ Swap Blocked' : risk.tradeGuardrails.requiresHighRiskConfirm ? '⚠ Review & Swap' : '⚡ 1-Tap Swap'}
        </button>
      </div>`;

    // Handoff QR & share link
    const deepLink = `seekerlens://scan?mint=${token.address}`;
    els.handoffCard.hidden = false;
    els.handoffQr.src = `/api/qr?mint=${encodeURIComponent(token.address)}`;
    els.deepLinkText.textContent = deepLink;
    els.deepLinkAnchor.href = deepLink;

    // Upstream endpoints + raw JSON
    const missing = new Set(r.coingecko.missingEndpoints || []);
    els.endpointsList.innerHTML = r.coingecko.endpoints
      .map((ep) => {
        const isMissing = [...missing].some((m) => ep.includes(`/${m}?`) || ep.endsWith(`/${m}`));
        return `<div class="endpoint-line ${isMissing ? 'missing' : ''}">${isMissing ? '⚠' : '✓'} GET ${esc(ep)}${isMissing ? ' (not returned)' : ''}</div>`;
      })
      .join('');
    els.copyJsonBtn.disabled = false;
    els.rawApiLink.href = `/api/token/${encodeURIComponent(token.address)}`;
    if (!els.rawJson.hidden) els.rawJson.textContent = JSON.stringify(r, null, 2);
  }

  async function runScan(input, { updateUrl = true } = {}) {
    const trimmed = (input || '').trim();
    if (!trimmed) return;
    const seq = ++requestSeq;
    showError('');
    setLoading(true);
    try {
      const report = await api('/api/scan', { method: 'POST', body: JSON.stringify({ input: trimmed }) });
      if (seq !== requestSeq) return;
      currentReport = report;
      activeTab = 'checks';
      renderReport(report);
      document.querySelectorAll('.chip').forEach((c) => {
        c.classList.toggle('active', c.dataset.mint === report.token.address);
      });
      if (updateUrl) {
        const url = new URL(window.location.href);
        url.searchParams.set('mint', report.token.address);
        window.history.replaceState({}, '', url);
      }
    } catch (err) {
      if (seq !== requestSeq) return;
      showError(err.message || 'Scan failed.');
      if (!currentReport) {
        els.phoneContent.innerHTML = `<div class="loading-state"><div style="font-size:36px">🦎</div><div class="loading-title">Could not score this input</div><div class="loading-sub">${esc(err.message)}</div></div>`;
      }
    } finally {
      if (seq === requestSeq) setLoading(false);
    }
  }

  // Events
  els.form.addEventListener('submit', (e) => {
    e.preventDefault();
    void runScan(els.input.value);
  });

  els.pasteBtn.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        els.input.value = text.trim();
        els.input.focus();
      }
    } catch {
      els.input.focus();
      showError('Clipboard access was blocked by the browser — paste directly into the input (Ctrl/Cmd+V).');
    }
  });

  els.chips.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mint]');
    if (!btn) return;
    els.input.value = btn.dataset.mint;
    void runScan(btn.dataset.mint);
  });

  els.phoneContent.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn && currentReport) {
      activeTab = tabBtn.dataset.tab;
      const scrollTop = els.phoneContent.scrollTop;
      renderReport(currentReport);
      els.phoneContent.scrollTop = scrollTop;
      return;
    }
    const checkItem = e.target.closest('[data-check]');
    if (checkItem) {
      const detail = checkItem.querySelector('.check-detail');
      if (detail) detail.hidden = !detail.hidden;
    }
  });

  els.phoneBottom.addEventListener('click', (e) => {
    if (e.target.closest('#phone-swap-cta') && currentReport) {
      activeTab = 'swap';
      renderReport(currentReport);
    }
  });

  els.copyJsonBtn.addEventListener('click', async () => {
    if (!currentReport) return;
    const json = JSON.stringify(currentReport, null, 2);
    const willShow = els.rawJson.hidden;
    els.rawJson.hidden = !willShow;
    if (willShow) els.rawJson.textContent = json;
    try {
      await navigator.clipboard.writeText(json);
      els.copyJsonBtn.textContent = willShow ? 'Copied ✓ (click to hide)' : 'Copied ✓';
    } catch {
      els.copyJsonBtn.textContent = willShow ? 'Hide JSON preview' : 'Copy & preview JSON';
    }
    setTimeout(() => {
      els.copyJsonBtn.textContent = els.rawJson.hidden ? 'Copy & preview JSON' : 'Hide JSON preview';
    }, 1500);
  });

  // Boot
  void loadHealth();
  void loadDemos();
  const params = new URLSearchParams(window.location.search);
  const initialMint = params.get('mint') || params.get('token');
  const initial = initialMint || 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
  els.input.value = initial;
  void runScan(initial, { updateUrl: false });
})();
