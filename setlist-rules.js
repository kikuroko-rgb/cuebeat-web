// =====================================================================
// setlist-rules.js · 默认歌单、换歌规则推演与 3 分组智能点歌/限定引擎
// =====================================================================

function makeComboKey(showId, songName) {
    return `${showId}::${songName.trim()}`;
}

function parseComboKey(key) {
    const idx = key.indexOf('::');
    if (idx === -1) return { showId: '', song: key };
    return { showId: key.slice(0, idx), song: key.slice(idx + 2) };
}

function getComboMeta(showId, songName) {
    const key = makeComboKey(showId, songName);
    const raw = state.comboMeta[key] || {};
    const now = Date.now();
    const isSnoozed = Boolean(raw.snoozeUntil && raw.snoozeUntil > now);
    return {
        status: raw.status || 'pending',
        snoozeUntil: raw.snoozeUntil || null,
        isSnoozed,
        highlight: raw.highlight || '',
        isPriority: Boolean(raw.isPriority),
        rank: Number(raw.rank) || 0
    };
}

function updateComboMeta(showId, songName, patch) {
    const key = makeComboKey(showId, songName);
    const prev = state.comboMeta[key] || { status: 'pending', snoozeUntil: null, highlight: '', isPriority: false };
    state.comboMeta[key] = { ...prev, ...patch };
}

function getShowSpecialSongs(showId) {
    return Array.isArray(state.showSpecials[showId]) ? state.showSpecials[showId] : [];
}

function getShowRequestInfo(showId, songName) {
    const reqList = state.showRequests[showId] || [];
    return reqList.find(r => r.song === songName) || null;
}

function isShowSpecialSong(showId, songName) {
    return getShowSpecialSongs(showId).includes(songName);
}

// 小卡片分类徽标口径：限定 > 点歌 > 常规（与 getGroupedSetlistForShow 分组完全一致，
// 保证一首歌只会亮一个分类标；手工搜进来、不在本场歌单里的歌返回空）
function getSongSetlistCategory(showId, songName) {
    if (!showId || !songName) return { type: '', reqInfo: null };
    if (isShowSpecialSong(showId, songName)) return { type: 'special', reqInfo: null };
    const reqInfo = getShowRequestInfo(showId, songName);
    if (reqInfo) return { type: 'request', reqInfo };
    const { regular } = getGroupedSetlistForShow(showId);
    if (regular.includes(songName)) return { type: 'regular', reqInfo: null };
    return { type: '', reqInfo: null };
}

// =====================================================================
// 场次编号：整场依次占整数（从基数起），特殊场（weight 0<w<1）显示
// 「上一整场 + 自上一整场以来的权重累计」但不推整数；weight 0 = 未演，
// 不占号。基数 = 列表第 1 场的实际编号（state.showNumberBase，默认 1）。
// 例：基数 99 + 前 9 场整场 + 0.33 场 → 108.33，下一场整场 = 109。
// 规则区间 startShowIndex/endShowIndex 按这个精确编号比较。
// =====================================================================
function getShowWeight(sh) {
    const w = Number(sh && sh.weight);
    return Number.isFinite(w) ? w : 1;
}

function formatShowNo(no) {
    const r = Math.round(Number(no) * 100) / 100;
    if (!Number.isFinite(r) || r <= 0) return '';
    return String(r);
}

function getShowDisplayNo(idx) {
    const shows = state.shows || [];
    if (idx < 0 || idx >= shows.length) return 0;
    const base = Number(state.showNumberBase);
    let counter = Number.isFinite(base) && base >= 1 ? Math.floor(base) : 1;
    let frac = 0;
    let no = 0;
    for (let i = 0; i <= idx; i++) {
        const w = getShowWeight(shows[i]);
        if (w >= 1) { no = counter; counter += 1; frac = 0; }
        else if (w <= 0) { no = 0; }
        else { frac += w; no = (counter - 1) + frac; }
    }
    return no;
}

// 展示位统一走这里：整场「第 99 场」、小数「第 108.33 场」、未演「未演」
function showNoText(idx) {
    const no = getShowDisplayNo(idx);
    return no > 0 ? `第 ${formatShowNo(no)} 场` : '未演';
}

// 生成对象里带编号（showIndex）的展示位用：0 = 未演
function showIndexText(no) {
    return Number(no) > 0 ? `第 ${formatShowNo(no)} 场` : '未演';
}

function formatSongWithRequestTag(showId, songName) {
    if (isShowSpecialSong(showId, songName)) {
        return `[单场限定] 《${songName}》`;
    }
    const info = getShowRequestInfo(showId, songName);
    if (!info) return `《${songName}》`;
    const tags = [`点歌${info.order}`];
    if (info.zone) tags.push(`${info.zone}区`);
    if (info.isOnline) tags.push('网选');
    return `[${tags.join('·')}] 《${songName}》`;
}

// 获取单场常规歌单（排除单场限定与点歌后的基准/规则/微调列表）
function getBaseRegularSetlistForShow(showId) {
    let list = [];
    if (state.showOverrides[showId] && Array.isArray(state.showOverrides[showId].customList)) {
        list = [...state.showOverrides[showId].customList];
    } else {
        const showIdx = state.shows.findIndex(s => s.id === showId);
        list = [...state.baseSongs];

        state.rules.forEach(rule => {
            if (rule.enabled === false) return;
            const showNumber = getShowDisplayNo(showIdx);   // 精确编号（含 0.33 这类小数）
            const startOk = showNumber >= (rule.startShowIndex || 1);
            const endOk = !rule.endShowIndex || showNumber <= rule.endShowIndex;
            if (!startOk || !endOk) return;

            if (rule.type === 'replace') {
                list = list.map(s => (s === rule.targetSong ? rule.replacementSong : s));
            } else if (rule.type === 'add') {
                if (rule.targetSong && !list.includes(rule.targetSong)) {
                    list.push(rule.targetSong);
                }
            } else if (rule.type === 'remove') {
                list = list.filter(s => s !== rule.targetSong);
            }
        });
    }
    return list;
}

// 3 分组结构化歌单：1.单场限定（最优先） -> 2.点歌（第二优先） -> 3.常规歌单（第三）
function getGroupedSetlistForShow(showId) {
    const specials = [...getShowSpecialSongs(showId)];
    const requests = (state.showRequests[showId] || []).filter(r => r.song && !specials.includes(r.song));
    const reqSongNames = new Set(requests.map(r => r.song));
    const specialSet = new Set(specials);

    const regular = getBaseRegularSetlistForShow(showId).filter(
        s => !specialSet.has(s) && !reqSongNames.has(s)
    );

    return { specials, requests, regular };
}

// 扁平化合并列表（按优先级顺序：单场限定 -> 点歌 -> 常规歌单）
function getEffectiveSetlistForShow(showId) {
    const { specials, requests, regular } = getGroupedSetlistForShow(showId);
    return [...specials, ...requests.map(r => r.song), ...regular];
}

// 智能点歌 / 限定文本解析：
// 1. 剥离中英文括号 (...) / （...） 提取纯文本作为亮点/连点加唱备注（不含括号）
// 2. 识别 A/B/C/D 方位（未知留空）
// 3. 第 3 首起默认网选
// 分首规则：空格 / 逗号（,，）/ 顿号（、）/ 分号 / 换行 / 书名号《》 都是分首；
// 圆括号是附加项，永远黏在最近一首歌上（含《X》后紧跟的（+演员））；
// 《》里的空格不切分（保护英文歌名）；漏写半个《》时结尾照常冲刷、由清理剥括号兜底
function parseSmartRequestInput(rawText, existingCount = 0) {
    const tokens = [];
    let buf = '';
    let depth = 0;        // 圆括号深度
    let inBook = false;   // 正在收《》歌名
    let bookDone = false; // 刚收完一个完整《X》，等下一个边界再冲（让附加项黏上来）

    const flush = () => {
        if (buf.trim()) tokens.push(buf.trim());
        buf = '';
        bookDone = false;
    };

    for (let i = 0; i < rawText.length; i++) {
        const ch = rawText[i];
        if (ch === '(' || ch === '（') {
            depth++;
            buf += ch;
        } else if (ch === ')' || ch === '）') {
            depth = Math.max(0, depth - 1);
            buf += ch;
        } else if (ch === '《' && depth === 0) {
            flush();            // 《 前面的散字自成一首
            inBook = true;
            buf = '《';
        } else if (ch === '》' && inBook) {
            buf += '》';
            inBook = false;
            bookDone = true;    // 歌已完整，但不立刻冲刷——（+演员）还要黏上来
        } else if (depth === 0 && !inBook && /[\s,，、;；\n\r]/.test(ch)) {
            flush();
        } else {
            // 《A》后面直接跟裸文本（如《我害怕》顽疾）：散字另起一首
            if (bookDone && depth === 0 && ch !== '(' && ch !== '（') flush();
            buf += ch;
        }
    }
    flush();

    const parsed = [];
    tokens.forEach(tok => {
        let cleaned = tok.replace(/^(点歌[:：]?|点歌\d+[:：]?)/i, '').trim();
        if (!cleaned) return;

        let extractedNote = '';
        cleaned = cleaned.replace(/[（(]([^()（）]+)[)）]/g, (_, inner) => {
            extractedNote = inner.trim();
            return '';
        }).trim();

        let zone = '';
        const prefixMatch = cleaned.match(/^([ABCDabcd])区?\s*(.+)$/);
        const suffixMatch = cleaned.match(/^(.+?)\s*([ABCDabcd])区?$/);
        if (prefixMatch) {
            zone = prefixMatch[1].toUpperCase();
            cleaned = prefixMatch[2].trim();
        } else if (suffixMatch) {
            cleaned = suffixMatch[1].trim();
            zone = suffixMatch[2].toUpperCase();
        }

        cleaned = cleaned.replace(/^[《<【「]+|[》>】」]+$/g, '').trim();
        if (!cleaned) return;

        const order = existingCount + parsed.length + 1;
        const isOnline = order >= 3;

        parsed.push({
            song: cleaned,
            order,
            zone,
            isOnline,
            extractedNote
        });
    });

    return parsed;
}

function getRecentTopRequestedSongs() {
    const freq = {};
    Object.values(state.showRequests || {}).forEach(list => {
        if (!Array.isArray(list)) return;
        list.forEach(item => {
            if (item.song) freq[item.song] = (freq[item.song] || 0) + 1;
        });
    });

    const sorted = Object.entries(freq)
        .sort((a, b) => b[1] - a[1])
        .map(entry => entry[0]);

    const fallbackSeeds = ['女鞋', '绅士', '意外', '方圆几里', '迟迟', '洛城', '野心', '渡', '其实', '认真的雪'];
    fallbackSeeds.forEach(name => {
        if (!sorted.includes(name) && sorted.length < 10) sorted.push(name);
    });

    return sorted.slice(0, 10);
}

function getAllDrawableCombos(scopeShows = null) {
    const targetShows = Array.isArray(scopeShows) ? scopeShows : state.shows;
    const combos = [];
    targetShows.forEach(show => {
        const idx = state.shows.findIndex(s => s.id === show.id);
        const songs = getEffectiveSetlistForShow(show.id);
        songs.forEach(song => {
            const meta = getComboMeta(show.id, song);
            const isEligibleStatus = meta.status === 'pending' || meta.status === 'clip';
            if (isEligibleStatus && !meta.isSnoozed) {
                combos.push({
                    showId: show.id,
                    showIndex: getShowDisplayNo(idx),
                    showTitle: show.title,
                    song,
                    comboKey: makeComboKey(show.id, song),
                    meta,
                    reqInfo: getShowRequestInfo(show.id, song),
                    isSpecial: isShowSpecialSong(show.id, song)
                });
            }
        });
    });
    return combos;
}

function getActiveScopeShows() {
    if (state.useAllShowsPool) return state.shows;
    const validIds = (state.focusShowIds || []).filter(id => state.shows.some(s => s.id === id));
    if (validIds.length > 0) return state.shows.filter(s => validIds.includes(s.id));
    return state.shows;
}

function extractStopStationName(showTitle) {
    const noDate = String(showTitle || '').replace(/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\s*/, '').trim();
    const stationMatch = noDate.match(/^([^\s]+?站)/);
    if (stationMatch) return stationMatch[1];
    const firstToken = noDate.split(/\s+/)[0];
    return firstToken || noDate;
}

function autoLockLatestStopGroup(triggerSave = false) {
    if (!state.shows.length) {
        state.focusShowIds = [];
        return;
    }
    const latestShow = state.shows[state.shows.length - 1];
    const stationName = extractStopStationName(latestShow.title);
    const matched = state.shows.filter(s => extractStopStationName(s.title) === stationName);
    state.focusShowIds = matched.length > 0 ? matched.map(s => s.id) : [latestShow.id];
    state.useAllShowsPool = false;

    if (triggerSave) {
        saveState();
        renderFocusBannerAndInventory();
        renderFocusShowsChips();
        updateDrawMetrics();
        showToast(`已自动锁定最新站次：${stationName}（${state.focusShowIds.length} 场）`, 'success');
    }
}

function selectRecentNShowsForFocus(n) {
    if (!state.shows.length) return;
    const slice = state.shows.slice(-n);
    state.focusShowIds = slice.map(s => s.id);
    state.useAllShowsPool = false;
    saveState();
    renderFocusBannerAndInventory();
    renderFocusShowsChips();
    updateDrawMetrics();
    showToast(`已锁定最近 ${slice.length} 场作为主推池`, 'success');
}

function getActiveSnoozedCombos() {
    const list = [];
    const scopeShows = getActiveScopeShows();
    scopeShows.forEach(show => {
        const idx = state.shows.findIndex(s => s.id === show.id);
        const songs = getEffectiveSetlistForShow(show.id);
        songs.forEach(song => {
            const meta = getComboMeta(show.id, song);
            if (meta.isSnoozed && (meta.status === 'pending' || meta.status === 'clip')) {
                list.push({
                    showId: show.id,
                    showIndex: getShowDisplayNo(idx),
                    showTitle: show.title,
                    song,
                    meta
                });
            }
        });
    });
    return list;
}
// =====================================================================
// 本地歌名与亮点智能识别引擎（零 API · 词典/常用字/错别字精确优先 + 多曲目拆分）
// =====================================================================
const SONG_ALIAS_DICTIONARY = {
    '回不去': '在那天回不去的路上',
    '回不去的路': '在那天回不去的路上',
    '金斧子': '金斧子银斧子',
    '银斧子': '金斧子银斧子',
    '雅典娜': '我的雅典娜',
    '像风一样': '钢琴组曲·像风一样',
    '风': '钢琴组曲·像风一样',
    '你还要我怎样': '钢琴组曲·你还要我怎样',
    '哑巴': '钢琴组曲·哑巴',
    '刚刚好': '钢琴组曲·刚刚好',
    '最好': '钢琴组曲·最好',
    '爱好': '钢琴组曲·爱好',
    '违背': '违背的青春',
    '青春': '违背的青春',
    '凤毛': '凤毛麟角',
    '深深': '深深爱过你',
    '女鞋': '高跟鞋',
    '高跟鞋': '女鞋',
    '粉砖': '粉钻',
    '粉钻儿': '粉钻',
    '没人': '媚人',
    '美人': '媚人',
    '离别': '在那天回不去的路上',
    '认真的学': '认真的雪'
};

function getMergedSongAliases() {
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    const disabled = (typeof state !== 'undefined' && Array.isArray(state.disabledBuiltinAliases))
        ? new Set(state.disabledBuiltinAliases)
        : new Set();
    const baseFiltered = {};
    Object.entries(SONG_ALIAS_DICTIONARY).forEach(([k, v]) => {
        if (!disabled.has(k)) baseFiltered[k] = v;
    });
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    const custom = (typeof state !== 'undefined' && state.customSongAliases && typeof state.customSongAliases === 'object')
        ? state.customSongAliases
        : {};
    return { ...baseFiltered, ...custom };
}

// 为弹窗顶部提取高精度候选歌名（纯歌名数组，结合错字映射 + 共享字 + 常用亮点曲）
function getHighConfidenceSongGuesses(rawLine, showSongs) {
    const songs = Array.isArray(showSongs) ? showSongs : [];
    const text = String(rawLine || '').trim();
    const normText = normalizeSongForMatch(text);
    const ranked = [];
    const seen = new Set();

    const pushCandidate = (song, score) => {
        if (!song || seen.has(song) || !songs.includes(song)) return;
        seen.add(song);
        ranked.push({ song, score });
    };

    const merged = getMergedSongAliases();
    Object.entries(merged).forEach(([alias, canonical]) => {
        const matched = songs.find(s => s === canonical || normalizeSongForMatch(s).includes(normalizeSongForMatch(canonical)));
        if (matched && normText && normText.includes(normalizeSongForMatch(alias))) {
            pushCandidate(matched, 100 + alias.length * 5);
        }
    });

    const chars = Array.from(new Set(normText.split(''))).filter(c => /[一-龥]/.test(c));
    songs.forEach(s => {
        const core = normalizeSongForMatch(s.replace(/^钢琴组曲[·.\s-]*/, ''));
        let hitChars = 0;
        chars.forEach(c => {
            if (core.includes(c)) hitChars++;
        });
        if (hitChars > 0) {
            pushCandidate(s, 50 + hitChars * 12 - Math.abs(core.length - normText.length));
        }
    });

    const frequentPool = ['媚人', '粉钻', '在那天回不去的路上', '认真的雪', '违背的青春', '念', '野心', '绅士', '演员', '天外来物', '骆驼', '丑八怪', '动物世界', '怪咖', '渡'];
    frequentPool.forEach((name, idx) => {
        const found = songs.find(s => s === name || s.endsWith(name));
        if (found) pushCandidate(found, 20 - idx);
    });

    songs.forEach((s, idx) => {
        pushCandidate(s, 5 - idx * 0.01);
    });

    ranked.sort((a, b) => b.score - a.score);
    return ranked.slice(0, 15).map(r => r.song);
}

// 从一句未直中文本中提取错别字触发词（例如“没人 太好听了” -> “没人”）
function extractWrongTriggerToken(rawLine, chosenSong) {
    const clean = String(rawLine || '').trim();
    if (!clean) return '';
    const firstChunk = clean.split(/[\s，,。.！!？?：:；;、]+/)[0].replace(/^[《<【「]+|[》>】」]+$/g, '').trim();
    if (!firstChunk || firstChunk.length > 8) return '';
    if (normalizeSongForMatch(firstChunk) === normalizeSongForMatch(chosenSong)) return '';
    return firstChunk;
}

function normalizeSongForMatch(str) {
    return String(str || '')
        .toLowerCase()
        .replace(/[《》<>【】「」()（）·\s\-_，,。.！!？?：:；;、]/g, '');
}

function escapeRegExpForMatch(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findSongHitAtPos(text, startIdx, showSongs) {
    const songs = Array.isArray(showSongs) ? showSongs : [];
    const sub = text.slice(startIdx);
    if (!sub.trim()) return null;

    const mergedAliases = getMergedSongAliases();

    // 1. 常用字 / 别名 / 错别字映射优先（长词优先）
    const aliases = Object.keys(mergedAliases).sort((a, b) => b.length - a.length);
    for (const alias of aliases) {
        const canonical = mergedAliases[alias];
        const showSong = songs.find(s =>
            s === canonical ||
            normalizeSongForMatch(s).includes(normalizeSongForMatch(canonical))
        );
        if (!showSong) continue;

        if (alias.length === 1) {
            const re = new RegExp(`(?:^|[\\s，,。.！!？?：:；;、《<【「])(${escapeRegExpForMatch(alias)})(?:$|[\\s，,。.！!？?：:；;、》>】」])`);
            const m = sub.match(re);
            // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
            if (m && typeof m.index === 'number') {
                const off = m[0].indexOf(m[1]);
                const pos = startIdx + m.index + (off >= 0 ? off : 0);
                return {
                    song: showSong,
                    token: alias,
                    absStart: pos,
                    absEnd: pos + alias.length,
                    reason: `常用字/映射「${alias}」`
                };
            }
        } else {
            const idxInSub = sub.indexOf(alias);
            if (idxInSub !== -1) {
                return {
                    song: showSong,
                    token: alias,
                    absStart: startIdx + idxInSub,
                    absEnd: startIdx + idxInSub + alias.length,
                    reason: `映射/错别字「${alias}」`
                };
            }
        }
    }

    // 2. 本场歌单全名或去前缀核心词匹配（长词优先，取消无词典两字子串盲猜）
    const items = [];
    songs.forEach(s => {
        const core = s.replace(/^钢琴组曲[·.\s-]*/, '').trim();
        if (s.length >= 2) items.push({ song: s, token: s, reason: `歌名「${s}」` });
        if (core.length >= 2 && core !== s) items.push({ song: s, token: core, reason: `核心词「${core}」` });
    });
    items.sort((a, b) => b.token.length - a.token.length);

    for (const it of items) {
        const idxInSub = sub.indexOf(it.token);
        if (idxInSub !== -1) {
            return {
                song: it.song,
                token: it.token,
                absStart: startIdx + idxInSub,
                absEnd: startIdx + idxInSub + it.token.length,
                reason: it.reason
            };
        }
    }

    // 3. 单字歌名仅在独立词边界或句首/标点后出现时匹配
    for (const s of songs) {
        const core = s.replace(/^钢琴组曲[·.\s-]*/, '').trim();
        if (core.length === 1) {
            const re = new RegExp(`(?:^|[\\s，,。.！!？?：:；;、《<【「])(${escapeRegExpForMatch(core)})(?:$|[\\s，,。.！!？?：:；;、》>】」])`);
            const m = sub.match(re);
            // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
            if (m && typeof m.index === 'number') {
                const off = m[0].indexOf(m[1]);
                const pos = startIdx + m.index + (off >= 0 ? off : 0);
                return {
                    song: s,
                    token: core,
                    absStart: pos,
                    absEnd: pos + core.length,
                    reason: `单字歌名「${core}」`
                };
            }
        }
    }

    return null;
}

function parseMultiSongHighlights(rawInput, showSongs) {
    const raw = String(rawInput || '').trim();
    if (!raw) return [];

    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const results = [];

    lines.forEach(line => {
        const hits = [];
        let cursor = 0;
        while (cursor < line.length) {
            const hit = findSongHitAtPos(line, cursor, showSongs);
            if (!hit) break;
            if (hits.length === 0 || hit.absStart >= hits[hits.length - 1].absEnd) {
                hits.push(hit);
                cursor = hit.absEnd;
            } else {
                cursor = hit.absStart + 1;
            }
        }

        if (hits.length === 0) {
            results.push({
                matchedSong: '',
                extractedNote: line,
                matchReason: '未匹配到歌名',
                rawLine: line
            });
            return;
        }

        if (hits.length === 1) {
            const h = hits[0];
            let note = (line.slice(0, h.absStart) + ' ' + line.slice(h.absEnd))
                .replace(/[《》<>【】「」]/g, '')
                .replace(/^[\s，,。.！!？?：:；;、-]+|[\s，,。.！!？?：:；;、-]+$/g, '')
                .trim();
            results.push({
                matchedSong: h.song,
                extractedNote: note || line,
                matchReason: h.reason,
                rawLine: line
            });
            return;
        }

        for (let i = 0; i < hits.length; i++) {
            const cur = hits[i];
            const nextStart = (i + 1 < hits.length) ? hits[i + 1].absStart : line.length;
            let seg = line.slice(cur.absEnd, nextStart)
                .replace(/[《》<>【】「」]/g, '')
                .replace(/^[\s，,。.！!？?：:；;、-]+|[\s，,。.！!？?：:；;、-]+$/g, '')
                .trim();
            results.push({
                matchedSong: cur.song,
                extractedNote: seg || `${cur.token}（已识别）`,
                matchReason: `${cur.reason} · 多曲拆分`,
                rawLine: line
            });
        }
    });

    return results;
}

function matchSongAndExtractHighlight(rawInput, showSongs) {
    const list = parseMultiSongHighlights(rawInput, showSongs);
    const firstHit = list.find(x => x.matchedSong);
    return firstHit || null;
}