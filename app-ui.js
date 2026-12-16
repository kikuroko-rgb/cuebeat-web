// =====================================================================
// app-ui.js · 全局状态初始化、左侧滑出抽屉、排期工作台、3分组歌单与五大视图渲染
// =====================================================================
let state = {
    baseSongs: [],
    shows: [],
    rules: [],
    showOverrides: {},
    showSpecials: {},   // showId -> [songName, ...] (最优先：单场限定)
    showRequests: {},   // showId -> [{ song, order, zone, isOnline }] (第二优先：点歌)
    comboMeta: {},
    showNotes: {},
    showCasualNotes: {},
    songScheduleDates: {},
    highlightOrder: {},   // showId -> [songName, ...]（「亮点」tab 的手动排序，只影响该 tab）
    customSongAliases: {},
    disabledBuiltinAliases: [],
    pendingHighlights: {},
    schedules: {},

    showNumberBase: 1,   // 编号基数：列表第 1 场的实际编号（整场依次 +1，特殊场只加小数）

    focusShowIds: [],
    useAllShowsPool: false,

    activeMainTab: 'schedule',
    activeLibSubTab: 'base',
    targetScheduleDate: getTodayStr(),
    drawMode: 'both',
    priorityOnly: false,
    lockedSongName: '',
    lockedShowId: '',
    isRolling: false,
    currentPick: null,

    selectedNotesShowId: '',
    selectedNotesSong: '',

    selectedSetlistShowId: '',
    smartEntryCategory: 'request', // 'request' | 'special'
    renameContext: null,

    calSubMode: 'timeline',
    timelineFilter: 'all',
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(),
    selectedCalDate: getTodayStr(),
    backfillModalDate: getTodayStr(),
    backfillModalShowId: '',   // 搜歌弹窗锁定的场次；'__all__' 表示全部场次（不筛选）
    backfillManualShowDate: '', // 手动选过场次对应的排期日；换日期即重算默认
    calAddStatusType: 'pending'
};

let setlistDiaryDebounceTimer = null;

// 本机记住上次选中的场次（仅 localStorage，不进云端 payload）
const SHOW_SELECTION_PREF_KEY = 'cuebeat_selected_show_v1';

function loadShowSelectionPref() {
    try {
        const raw = localStorage.getItem(SHOW_SELECTION_PREF_KEY);
        const obj = raw ? JSON.parse(raw) : {};
        return obj && typeof obj === 'object' ? obj : {};
    } catch (e) {
        return {};
    }
}

function saveShowSelectionPref(patch) {
    if (!patch || typeof patch !== 'object') return;
    try {
        const cur = loadShowSelectionPref();
        localStorage.setItem(SHOW_SELECTION_PREF_KEY, JSON.stringify(Object.assign({}, cur, patch)));
    } catch (e) {}
}

async function initApp() {
    loadGitHubConfig();

    let saved = null;
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    try {
        // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
        const raw = localStorage.getItem(LOCAL_DATA_KEY)
            || localStorage.getItem('cuebeat_scheduler_v8')
            || localStorage.getItem('cuebeat_scheduler_v7');
        if (raw) saved = JSON.parse(raw);
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    } catch (e) {}

    if (saved && Array.isArray(saved.shows) && saved.shows.length > 0) {
        state.baseSongs = saved.baseSongs || [];
        state.shows = saved.shows || [];
        state.rules = saved.rules || [];
        state.showOverrides = saved.showOverrides || {};
        state.showSpecials = saved.showSpecials || {};
        state.showRequests = saved.showRequests || {};
        state.comboMeta = saved.comboMeta || {};
        state.showNotes = saved.showNotes || {};
        state.showCasualNotes = saved.showCasualNotes || {};
        state.songScheduleDates = saved.songScheduleDates || {};
        state.highlightOrder = saved.highlightOrder || {};
        state.customSongAliases = saved.customSongAliases || {};
        state.disabledBuiltinAliases = Array.isArray(saved.disabledBuiltinAliases) ? saved.disabledBuiltinAliases : [];
        state.pendingHighlights = saved.pendingHighlights || {};
        state.schedules = saved.schedules || {};
        state.showNumberBase = Number(saved.showNumberBase) || 1;
        state.focusShowIds = Array.isArray(saved.focusShowIds) ? saved.focusShowIds : [];
        state.useAllShowsPool = Boolean(saved.useAllShowsPool);
    } else {
        state.baseSongs = [...DEMO_SEED_DATA.baseSongs];
        state.shows = JSON.parse(JSON.stringify(DEMO_SEED_DATA.shows));
        state.rules = JSON.parse(JSON.stringify(DEMO_SEED_DATA.rules));
        state.showOverrides = {};
        state.showSpecials = {};
        state.showRequests = {};
        state.comboMeta = JSON.parse(JSON.stringify(DEMO_SEED_DATA.comboMeta));
        state.showNotes = JSON.parse(JSON.stringify(DEMO_SEED_DATA.showNotes));
        state.schedules = {};
        autoLockLatestStopGroup(false);
        localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(buildCurrentPayload()));
    }

    // 历史重复空壳场次清理（幂等，没重复就静默）
    const prunedShellCount = pruneDuplicateShellShows();
    if (prunedShellCount > 0) {
        saveState();
        setTimeout(() => showToast(`已清理 ${prunedShellCount} 个重复空壳场次`, 'info'), 650);
    }

    const validFocus = (state.focusShowIds || []).filter(id => state.shows.some(s => s.id === id));
    if (validFocus.length === 0 && state.shows.length > 0) {
        autoLockLatestStopGroup(false);
    } else {
        state.focusShowIds = validFocus;
    }

    if (state.shows.length > 0) {
        const savedSelPref = loadShowSelectionPref();
        const savedSetlistId = savedSelPref.setlistShowId && state.shows.some(s => s.id === savedSelPref.setlistShowId) ? savedSelPref.setlistShowId : '';
        const savedNotesId = savedSelPref.notesShowId && state.shows.some(s => s.id === savedSelPref.notesShowId) ? savedSelPref.notesShowId : '';
        state.selectedSetlistShowId = savedSetlistId || state.shows[state.shows.length - 1].id;
        state.selectedNotesShowId = savedNotesId || state.shows[state.shows.length - 1].id;
    }

    state.targetScheduleDate = getTodayStr();
    document.getElementById('dock-target-date-input').value = state.targetScheduleDate;

    // 历史重复排期一次性合并（幂等，没重复就静默）
    const mergedDupCount = dedupeAllSchedules();
    if (mergedDupCount > 0) {
        saveState();
        // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
        setTimeout(() => showToast(`已合并 ${mergedDupCount} 条重复排期`, 'info'), 700);
    }

    refreshAllViews();
    lucide.createIcons();

    if (ghConfig.token && ghConfig.autoSync) {
        pullDataFromGitHub(true);
    }
}

function refreshAllViews() {
    updateTopHeaderStats();
    updateQuickDatePills();
    renderFocusBannerAndInventory();
    renderFocusShowsChips();
    syncDrawLockOptions();
    updateDrawMetrics();
    renderScheduleWorkspaceBoard();
    renderNotesView();
    renderSetlistView();
    renderCalendarView();
    renderLibraryViews();
}

function updateTopHeaderStats() {
    const avail = getAllDrawableCombos();
    let doneCount = 0;
    Object.values(state.comboMeta).forEach(m => {
        if (m.status === 'full' || m.status === 'insufficient') doneCount++;
    });
    document.getElementById('top-done-count').textContent = doneCount;
    document.getElementById('top-avail-count').textContent = avail.length;
}

// =====================================================================
// 右上角菜单触发 -> 左侧滑出抽屉 & 隐藏的「曲库同步」视图呼出
// =====================================================================
function openLeftSlideDrawer() {
    const drawer = document.getElementById('left-slide-drawer');
    document.getElementById('left-drawer-backdrop').classList.remove('hidden');
    drawer.classList.remove('-translate-x-full', 'opacity-0', 'pointer-events-none');
    lucide.createIcons();
}

function closeLeftSlideDrawer() {
    const drawer = document.getElementById('left-slide-drawer');
    document.getElementById('left-drawer-backdrop').classList.add('hidden');
    drawer.classList.add('-translate-x-full', 'opacity-0', 'pointer-events-none');
}

function openHiddenLibraryFromDrawer(subTab = 'excluded') {
    closeLeftSlideDrawer();
    switchMainTab('library');
    switchLibSubTab(subTab);
}

// =====================================================================
// 底部 4 标签导航（支持切换至隐藏视图 library）
// =====================================================================
function switchMainTab(tabName) {
    if (state.activeMainTab === 'notes' && tabName !== 'notes') {
        flushPendingHighlightsToDiary(false);
    }
    state.activeMainTab = tabName;

    // 离开歌单页就退出多选，防止操作条残留在别的页面上
    if (tabName !== 'setlist' && setlistSelectState.active) {
        exitSetlistSelectMode(true);
    }

    // 离开排期页就退出排期的多选 / 排序，底条（含撤销条）跟着收起来
    if (tabName !== 'schedule') {
        if (schedSortMode) toggleSchedSortMode(false);
        if (schedSelectMode) exitSchedSelectMode();
        if (schedUndoSnapshot) {
            schedUndoSnapshot = null;
            if (schedUndoTimer) { clearTimeout(schedUndoTimer); schedUndoTimer = null; }
            updateSchedSelectBar();
        }
    }

    document.querySelectorAll('.tab-view').forEach(el => el.classList.add('hidden'));
    document.getElementById(`view-${tabName}`).classList.remove('hidden');

    if (tabName !== 'schedule') {
        toggleDockFilterDrawer(false);
    }

    document.querySelectorAll('.main-nav-btn').forEach(btn => {
        const isTarget = btn.dataset.maintab === tabName;
        btn.className = isTarget
            ? 'main-nav-btn py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-white bg-white/15 transition'
            : 'main-nav-btn py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-white/65 hover:text-white transition';
    });

    if (tabName === 'schedule') {
        renderFocusBannerAndInventory();
        updateDrawMetrics();
        renderScheduleWorkspaceBoard();
    } else if (tabName === 'notes') {
        renderNotesView();
    } else if (tabName === 'setlist') {
        renderSetlistView();
    } else if (tabName === 'calendar') {
        renderCalendarView();
    } else if (tabName === 'shows') {
        renderShowsSheet();
    } else if (tabName === 'library') {
        renderLibraryViews();
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
    lucide.createIcons();
}

// =====================================================================
// 视图 1：主排期工作台（逐场独立剩余胶囊 + 场次前置紧凑卡片）
// =====================================================================
function toggleFocusShowsDrawer(forceState) {
    const drawer = document.getElementById('focus-shows-drawer');
    if (forceState === false) { drawer.classList.add('hidden'); return; }
    if (forceState === true) drawer.classList.remove('hidden');
    else drawer.classList.toggle('hidden');
    renderFocusShowsChips();
    lucide.createIcons();
}

function renderFocusShowsChips() {
    const container = document.getElementById('focus-shows-chips-grid');
    if (!container) return;

    container.innerHTML = state.shows.map((sh, idx) => {
        const isSelected = !state.useAllShowsPool && state.focusShowIds.includes(sh.id);
        return `
            <button onclick="toggleFocusShowId('${sh.id}')" class="px-2.5 py-1 rounded-full text-[13px] font-bold border transition flex items-center gap-1 cursor-pointer ${
                isSelected
                    ? 'bg-[#1B4332] text-white border-[#1B4332] shadow-2xs'
                    : 'bg-[#F5F7F4] text-[#5A6B62] border-[#D5DFD9] hover:text-[#143628]'
            }">
                <span class="font-mono text-[11.5px] opacity-80">#${idx + 1}</span>
                <span>${escapeHtml(sh.title)}</span>
            </button>
        `;
    }).join('');
}

async function toggleFocusShowId(showId) {
    state.useAllShowsPool = false;
    const exists = state.focusShowIds.includes(showId);
    if (exists) {
        if (state.focusShowIds.length <= 1) {
            showToast('至少保留 1 场作为主推场次（或切至全巡演池）', 'warning');
            return;
        }
        state.focusShowIds = state.focusShowIds.filter(id => id !== showId);
    } else {
        state.focusShowIds.push(showId);
    }
    await saveState();
    renderFocusShowsChips();
    renderFocusBannerAndInventory();
    syncDrawLockOptions();
    updateDrawMetrics();
}

async function toggleAllShowsPoolMode() {
    await setAllShowsPoolMode(!state.useAllShowsPool);
}

async function setAllShowsPoolMode(useAll) {
    state.useAllShowsPool = Boolean(useAll);
    if (!state.useAllShowsPool && state.focusShowIds.length === 0) {
        autoLockLatestStopGroup(false);
    }
    await saveState();
    renderFocusBannerAndInventory();
    renderFocusShowsChips();
    syncDrawLockOptions();
    updateDrawMetrics();
    showToast(
        state.useAllShowsPool ? '已切换至全巡演池（低频全量随机模式）' : '已切回当期主推场次锁定模式',
        'info'
    );
}

function quickToggleSingleShowFromPill(showId) {
    if (state.useAllShowsPool) {
        state.useAllShowsPool = false;
        state.focusShowIds = [showId];
        showToast('已切换仅抽这一场（再点一次恢复整站）', 'info');
    } else if (state.focusShowIds.length === 1 && state.focusShowIds[0] === showId) {
        autoLockLatestStopGroup(false);
        showToast('已恢复整站多场锁定', 'info');
    } else {
        state.focusShowIds = [showId];
        showToast('已切换仅抽这一场（再点一次恢复整站）', 'info');
    }
    saveState();
    renderFocusBannerAndInventory();
    renderFocusShowsChips();
    syncDrawLockOptions();
    updateDrawMetrics();
}

// 顶部主推胶囊折叠态（临时 UI 状态，不持久化；false = 默认收起为最后选定那一站）
let focusCapsulesExpanded = false;

function renderFocusBannerAndInventory() {
    const scopeShows = getActiveScopeShows();
    const modeBadge = document.getElementById('focus-mode-badge');
    const titleEl = document.getElementById('focus-pool-title');
    const restoreLink = document.getElementById('inline-restore-focus-link');
    const drawerCheckbox = document.getElementById('drawer-global-pool-checkbox');
    const dockMainBtnText = document.getElementById('dock-main-btn-text');

    if (drawerCheckbox) drawerCheckbox.checked = Boolean(state.useAllShowsPool);

    if (state.useAllShowsPool) {
        modeBadge.textContent = '低频全量池';
        modeBadge.className = 'sched-mode-badge sched-mode-badge-muted';
        titleEl.textContent = `全部巡演场次 (${state.shows.length} 场)`;
        if (restoreLink) restoreLink.classList.remove('hidden');
        if (dockMainBtnText) dockMainBtnText.textContent = '全巡演池随机抽一首';
    } else {
        modeBadge.textContent = '当期主推锁定';
        modeBadge.className = 'sched-mode-badge';
        if (restoreLink) restoreLink.classList.add('hidden');

        const stationNames = Array.from(new Set(scopeShows.map(s => extractStopStationName(s.title))));
        const displayStation = stationNames.length === 1
            ? `${stationNames[0]} (${scopeShows.length} 场)`
            : `${stationNames.slice(0, 2).join(' / ')}等 (${scopeShows.length} 场)`;
        titleEl.textContent = displayStation;

        if (dockMainBtnText) {
            dockMainBtnText.textContent = scopeShows.length === 1
                ? `仅抽 ${scopeShows[0].title.replace(/^\d{4}-\d{2}-\d{2}\s*/, '')}`
                : '从主推场次抽一首';
        }
    }

    const invBar = document.getElementById('per-show-inventory-bar');
    if (invBar) {
        let totalSum = 0;
        let remainSum = 0;

        // 折叠判定：已选场次归属多个站（leg 优先，空则站点名）或场次数量 > 12；收起时仅渲染最后选定那一站
        const capsuleStationKeys = scopeShows.map(s => String((s && s.leg) || '').trim() || extractStopStationName(s && s.title));
        const capsuleCanCollapse = new Set(capsuleStationKeys).size > 1 || scopeShows.length > 12;
        const capsuleTail = scopeShows.length > 0 ? scopeShows[scopeShows.length - 1] : null;
        const capsuleTailLeg = String((capsuleTail && capsuleTail.leg) || '').trim();
        const capsuleShows = (!capsuleCanCollapse || focusCapsulesExpanded)
            ? scopeShows
            : (capsuleTailLeg
                ? scopeShows.filter(s => String((s && s.leg) || '').trim() === capsuleTailLeg)
                : scopeShows.slice(-6));

        const capsuleToggleBtn = document.getElementById('focus-capsule-toggle-btn');
        if (capsuleToggleBtn) {
            if (!capsuleCanCollapse) {
                capsuleToggleBtn.classList.add('hidden');
            } else {
                capsuleToggleBtn.classList.remove('hidden');
                capsuleToggleBtn.textContent = focusCapsulesExpanded
                    ? '仅看主推站 ▴'
                    : `展开全部 (${scopeShows.length}场) ▾`;
            }
        }

        // 统计口径始终按完整已选范围（不随折叠变化）
        scopeShows.forEach(sh => {
            const songs = getEffectiveSetlistForShow(sh.id);
            totalSum += songs.length;
            songs.forEach(song => {
                const meta = getComboMeta(sh.id, song);
                if (meta.status === 'full' || meta.status === 'insufficient') {
                    // 已处理
                } else if (!meta.isSnoozed) {
                    remainSum++;
                }
            });
        });

        invBar.innerHTML = capsuleShows.map(sh => {
            const songs = getEffectiveSetlistForShow(sh.id);
            const total = songs.length;
            let doneCount = 0;
            let availCount = 0;

            songs.forEach(song => {
                const meta = getComboMeta(sh.id, song);
                if (meta.status === 'full' || meta.status === 'insufficient') {
                    doneCount++;
                } else if (!meta.isSnoozed) {
                    availCount++;
                }
            });

            const pct = total > 0 ? Math.min(100, Math.round((doneCount / total) * 100)) : 0;
            const shortName = sh.title.replace(/^\d{4}-/, '');
            const isSingleLocked = !state.useAllShowsPool && state.focusShowIds.length === 1 && state.focusShowIds[0] === sh.id;

            return `
                <button type="button" onclick="quickToggleSingleShowFromPill('${sh.id}')" title="点击切换只抽这一场 / 恢复多场" class="px-2.5 py-1.5 rounded-xl border text-left transition flex flex-col gap-1 min-w-[132px] cursor-pointer ${
                    isSingleLocked
                        ? 'bg-[#E1EDE2] border-[#93B79F] ring-1 ring-[#93B79F]/35'
                        : 'bg-[#F5F7F4] hover:bg-[#E9EEEB] border-[#D5DFD9]'
                }">
                    <div class="flex items-center justify-between gap-2 w-full">
                        <span class="text-[13px] font-extrabold text-sage-ink truncate">${escapeHtml(shortName)}</span>
                        <span class="text-[13px] font-mono font-bold ${availCount === 0 ? 'text-[#8C9A92]' : 'text-[#2D6A4F]'} shrink-0">剩 ${availCount}/${total}</span>
                    </div>
                    <div class="w-full h-1 rounded-full bg-white overflow-hidden">
                        <div class="h-full rounded-full bg-[#16A34A] transition-all duration-300" style="width: ${pct}%"></div>
                    </div>
                </button>
            `;
        }).join('');

        const todayStr = getTodayStr();
        let scheduledDaysCount = 0;
        let totalPlannedItems = 0;
        for (let i = 0; i < 14; i++) {
            const dStr = addDaysToDateStr(todayStr, i);
            const list = state.schedules[dStr] || [];
            if (list.length > 0) {
                scheduledDaysCount++;
                totalPlannedItems += list.length;
            }
        }
        document.getElementById('schedule-overview-sub').textContent =
            `已选 ${scopeShows.length} 场 · 合计余 ${remainSum}/${totalSum} 首 · 未来14天已排 ${scheduledDaysCount} 天(${totalPlannedItems}条)`;
    }
}

// 顶部主推胶囊折叠切换（仅重绘该区域，不持久化）
function toggleFocusCapsuleExpand() {
    focusCapsulesExpanded = !focusCapsulesExpanded;
    renderFocusBannerAndInventory();
}

// 排期顺序：优先级数字小的在前（1 最优先），没设优先级的排最后；
// 同一档再看排序模式里拖出来的手动顺序 manualOrder，最后按歌名拼音首字母
function getSchedTaskRank(task) {
    const r = Number(getComboMeta(task.showId, task.song).rank) || 0;
    return (r >= 1 && r <= 5) ? r : 0;
}

// manualOrder 存在 task 上（不是 comboMeta）：顺序是「这一天这张卡」的，不跨日期共享
function getSchedTaskManualOrder(task) {
    const n = Number(task && task.manualOrder);
    return (Number.isFinite(n) && n >= 0) ? n : Infinity;
}

function sortSchedTasks(tasks) {
    return tasks.slice().sort((a, b) => {
        const ra = getSchedTaskRank(a) || 99;
        const rb = getSchedTaskRank(b) || 99;
        if (ra !== rb) return ra - rb;
        const oa = getSchedTaskManualOrder(a);
        const ob = getSchedTaskManualOrder(b);
        if (oa !== ob) return oa < ob ? -1 : 1;
        return String(a.song).localeCompare(String(b.song), 'zh-Hans-CN');
    });
}

function renderScheduleWorkspaceBoard() {
    renderFocusBannerAndInventory();
    const container = document.getElementById('schedule-board-list');
    const todayStr = getTodayStr();

    // 今天起 14 天固定展示（无排期也显示空档卡）
    const dateSet = new Set();
    for (let i = 0; i < 14; i++) {
        dateSet.add(addDaysToDateStr(todayStr, i));
    }
    // 今天之前的日期：当天还有未处理（状态仍是「未」）的任务才露出，全部处理完即隐藏
    Object.keys(state.schedules).forEach(d => {
        const arr = state.schedules[d];
        if (d >= todayStr || !Array.isArray(arr) || arr.length === 0) return;
        if (arr.some(t => getComboMeta(t.showId, t.song).status === 'pending')) {
            dateSet.add(d);
        }
    });

    const sortedDates = Array.from(dateSet).sort((a, b) => a.localeCompare(b));

    const html = sortedDates.map(dateStr => {
        const tasks = state.schedules[dateStr] || [];
        const isToday = dateStr === todayStr;
        const relLabel = getRelativeDateLabel(dateStr);
        const wk = getWeekdayLabel(dateStr);
        const isTarget = state.targetScheduleDate === dateStr;

        const dayBadge = isToday
            ? '<span class="px-2 py-0.5 rounded-md bg-coral text-white text-[11px] font-extrabold tracking-wide">今天</span>'
            : (relLabel !== dateStr.slice(5))
                ? `<span class="px-2 py-0.5 rounded-md bg-[#1B4332] text-white text-[11px] font-bold">${relLabel}</span>`
                : (tasks.length > 0
                    ? '<span class="px-1.5 py-0.5 rounded-md bg-[#E1EDE2] text-[#1B4332] text-[11px] font-bold">已排</span>'
                    : '');

        const tasksBodyHtml = tasks.length === 0
            ? `
                <div class="py-2 px-3 rounded-xl bg-[#F5F7F4]/85 border border-dashed border-[#D5DFD9] flex items-center justify-between gap-2">
                    <span class="text-[13px] text-[#7A8A80]">暂无排期（空档）</span>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <button onclick="drawForSpecificDate('${dateStr}')" class="px-2.5 py-1 rounded-full bg-coral-soft hover:bg-coral text-coral hover:text-white text-[13px] font-extrabold flex items-center gap-1 transition cursor-pointer">
                            <i data-lucide="dices" class="w-3 h-3"></i>
                            <span>抽一首填满</span>
                        </button>
                        <button onclick="openBackfillModalForDate('${dateStr}')" class="px-2.5 py-1 rounded-full bg-white hover:bg-[#2D6A4F] text-[#2D6A4F] hover:text-white border border-[#D5DFD9] text-[13px] font-bold transition cursor-pointer">
                            + 搜歌
                        </button>
                    </div>
                </div>
            `
            : (() => {
                const rowsArr = [];

                sortSchedTasks(tasks).forEach(task => {
                    const meta = getComboMeta(task.showId, task.song);
                    const isFull = meta.status === 'full';
                    const hl = resolveTaskHighlight(task.showId, task.song, task.highlightSnapshot);
                    const isOverdue = isScheduleTaskOverdue(dateStr, meta);
                    const rankNum = (Number(meta.rank) >= 1 && Number(meta.rank) <= 5) ? Number(meta.rank) : 0;

                    const isSpecial = isShowSpecialSong(task.showId, task.song);
                    const reqInfo = isSpecial ? null : getShowRequestInfo(task.showId, task.song);
                    const catBeforeHtml = isSpecial
                        ? '<span class="sched-badge sched-badge-special shrink-0">限定</span>'
                        : (reqInfo ? `<span class="sched-badge sched-badge-req shrink-0">点歌${reqInfo.order}</span>` : '');
                    const catAfterHtml = reqInfo
                        ? ((reqInfo.zone ? `<span class="sched-tag shrink-0">${escapeHtml(reqInfo.zone)}区</span>` : '')
                            + (reqInfo.isOnline ? '<span class="sched-tag sched-tag-online shrink-0">网选</span>' : ''))
                        : '';

                    let rowCls = isSpecial ? 'sched-task-row-special' : (reqInfo ? 'sched-task-row-request' : 'sched-task-row-regular');
                    if (meta.isPriority) rowCls += ' sched-task-row-priority';
                    if (isOverdue) rowCls += ' sched-task-row-overdue';
                    if (meta.status === 'full' || meta.status === 'insufficient') rowCls += ' sched-task-row-done';

                    const donePopCls = (schedDoneAnimTask && schedDoneAnimTask === task.id) ? ' sched-done-pop' : '';
                    const schedKey = schedSelectionKey(dateStr, task.id);
                    const isPicked = schedSelectedKeys.has(schedKey);

                    const inlineNoteHtml = hl ? `
                        <div class="sched-hl-line">
                            <i data-lucide="file-text" class="w-3 h-3"></i>
                            <span class="min-w-0 break-words leading-snug">${escapeHtml(hl)}</span>
                        </div>
                    ` : '';

                    rowsArr.push(`
                        <div data-sched-task="${escapeHtml(task.id)}" data-sched-date="${dateStr}" data-sched-rank="${rankNum}" onclick="schedRowClick(event, '${dateStr}', '${task.id}')" class="sched-task ${rowCls}${donePopCls}${schedSelectMode ? ' sched-task-selectable' : ''}${schedSortMode ? ' sched-task-sortable' : ''}${isPicked ? ' is-picked' : ''}">
                            <div class="flex items-center justify-between gap-2">
                                ${schedSortMode ? '<span class="sched-sort-handle" aria-hidden="true"><i data-lucide="grip-vertical" class="w-3.5 h-3.5"></i></span>' : ''}
                                ${schedSelectMode ? `<span class="sched-pick-circle${isPicked ? ' is-on' : ''}">${isPicked ? SETLIST_STATUS_DONE_SVG : ''}</span>` : ''}
                                <div class="min-w-0 flex-1 self-stretch cursor-pointer active:bg-[#EDF3EF] flex items-center gap-1 flex-nowrap overflow-hidden">
                                    ${rankNum ? `<span class="sched-rank-badge" title="优先级 ${rankNum}（数字越小越靠前）">${rankNum}</span>` : ''}
                                    ${isOverdue ? '<span class="sched-badge sched-badge-overdue shrink-0">逾期</span>' : ''}
                                    <span data-shc-open="1" title="点开本场卡片" class="text-[11.5px] font-bold text-[#7A8A80] truncate max-w-[36%] min-w-0 shrink-0 cursor-pointer active:text-forest">${escapeHtml(task.showTitle.replace(/^\d{4}-\d{2}-\d{2}\s*/, ''))}</span>
                                    <span class="flex items-center gap-[3px] min-w-0">
                                        ${catBeforeHtml}
                                        <span class="text-[13px] sm:text-[15px] font-extrabold truncate hover:underline ${isFull ? 'line-through text-[#7A8A80]' : 'text-[#143628]'}">《${escapeHtml(task.song)}》</span>
                                        ${catAfterHtml}
                                    </span>
                                </div>

                                <div class="flex items-center gap-1 shrink-0">
                                    <div class="sched-status-group shrink-0${schedSelectMode ? ' is-muted' : ''}">
                                        ${SCHED_STATUS_OPTS.map(o => {
                                            const on = meta.status === o.key;
                                            const label = (on && o.key === 'full') ? SETLIST_STATUS_DONE_SVG : (SCHED_KEY_LABEL[o.key] || o.label);
                                            return `<button type="button" onclick="tapSchedStatusKey('${dateStr}', '${task.id}', '${o.key}')" title="${o.title}" class="sched-status-key ${o.cls}${on ? ' is-on' : ''}">${label}</button>`;
                                        }).join('')}
                                    </div>
                                </div>
                            </div>
                            ${inlineNoteHtml}
                        </div>
                    `);
                });

                return `<div class="flex flex-col gap-1">${rowsArr.join('')}</div>`;
            })()

        return `
            <div data-sched-date="${dateStr}" class="bg-white rounded-2xl px-3 py-2 border transition shadow-soft flex flex-col gap-1.5 ${
                isToday
                    ? 'border-coral/50 ring-1 ring-coral/20'
                    : isTarget
                        ? 'border-[#93B79F]'
                        : 'border-[#D5DFD9]'
            }">
                <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                        <span class="sched-date-pill ${isToday ? 'is-today' : (tasks.length > 0 ? 'is-active' : 'is-empty')}">${dateStr.slice(5)}</span>
                        <span class="text-[12.5px] font-bold ${tasks.length > 0 || isToday ? 'text-[#26382F]' : 'text-[#8B9A91]'}">${wk}</span>
                        ${dayBadge}
                    </div>

                    ${tasks.length > 0 ? `
                        <div class="flex items-center gap-1.5">
                            <button onclick="drawForSpecificDate('${dateStr}')" class="px-2 py-0.5 rounded-full bg-coral-soft hover:bg-coral text-coral hover:text-white text-[11.5px] font-bold flex items-center gap-0.5 transition">
                                <i data-lucide="dices" class="w-3 h-3"></i>
                                <span>加抽</span>
                            </button>
                            <button onclick="openBackfillModalForDate('${dateStr}')" class="px-2 py-0.5 rounded-full bg-[#F5F7F4] hover:bg-[#2D6A4F] text-[#2D6A4F] hover:text-white border border-[#D5DFD9] text-[11.5px] font-bold transition">
                                + 搜歌
                            </button>
                        </div>
                    ` : ''}
                </div>

                <div class="flex flex-col gap-1">
                    ${tasksBodyHtml}
                </div>
            </div>
        `;
    }).join('');

    container.innerHTML = html;
    lucide.createIcons();
    bindScheduleBoardDrag();
}

// 导出文案用：优先曲在这一行最前加 ※（界面里不再用 🔥）
function priorityCopyPrefix(showId, song) {
    return getComboMeta(showId, song).isPriority ? '※' : '';
}

// =====================================================================
// 备注读值：歌单里有这首歌的记录 → 以记录为准（记录为空就是空）；
// 只有歌已经被移出歌单（完全没有记录）时才回退任务快照，保留「删歌后排期仍能复制旧文案」。
// 注意不能用 getComboMeta 判断存在性：它永远返回对象、highlight 兜底成 ''，永远为真。
// ⚠️ 这段在外部合并里被整体覆盖过两次，动这里之前先确认两个函数都还在。
// =====================================================================
function resolveTaskHighlight(showId, song, snapshot) {
    const key = makeComboKey(showId, song);
    const hasRecord = Boolean(state.comboMeta) && Object.prototype.hasOwnProperty.call(state.comboMeta, key);
    if (!hasRecord) return (snapshot || '').trim();
    return (getComboMeta(showId, song).highlight || '').trim();
}

// 备注写入时把已存在的排期任务快照一并改写，避免「删了又回来」
function syncTaskHighlightSnapshots(showId, song, highlight) {
    const next = (highlight || '').trim();
    Object.keys(state.schedules || {}).forEach(d => {
        const arr = state.schedules[d];
        if (!Array.isArray(arr)) return;
        arr.forEach(t => {
            if (t && t.showId === showId && t.song === song) t.highlightSnapshot = next;
        });
    });
}

function copySingleTaskSnippet(dateStr, taskId) {
    const task = (state.schedules[dateStr] || []).find(t => t.id === taskId);
    if (!task) return;
    const hl = resolveTaskHighlight(task.showId, task.song, task.highlightSnapshot);
    const songDisplay = formatSongWithRequestTag(task.showId, task.song);
    const text = `${priorityCopyPrefix(task.showId, task.song)}【${dateStr} 发布】${task.showTitle} - ${songDisplay}${hl ? `｜亮点：${hl}` : ''}`;
    copyToClipboard(text);
    showToast('已复制该条排期文案！', 'success');
}

function copyUpcomingScheduleSummary() {
    const todayStr = getTodayStr();
    const dates = Object.keys(state.schedules)
        // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
        .filter(d => d >= todayStr && state.schedules[d]?.length > 0)
        .sort((a, b) => a.localeCompare(b));

    if (dates.length === 0) {
        showToast('近期暂无排期可复制，点下方大按钮抽一首吧！', 'warning');
        return;
    }

    const lines = [];
    dates.forEach(d => {
        lines.push(`📅 ${d}（${getWeekdayLabel(d)}）：`);
        sortSchedTasks(state.schedules[d]).forEach((t, idx) => {
            const hl = resolveTaskHighlight(t.showId, t.song, t.highlightSnapshot);
            const songDisplay = formatSongWithRequestTag(t.showId, t.song);
            lines.push(`   ${priorityCopyPrefix(t.showId, t.song)}${idx + 1}. ${t.showTitle} - ${songDisplay}${hl ? `（亮点：${hl}）` : ''}`);
        });
    });
    copyToClipboard(lines.join('\n'));
    showToast(`已复制近期 ${dates.length} 天的完整排期表！`, 'success');
}

// =====================================================================
// 抽签筛选与抽中确认弹窗交互
// =====================================================================
function toggleDockFilterDrawer(forceState) {
    const drawer = document.getElementById('dock-filter-drawer');
    if (forceState === false) { drawer.classList.add('hidden'); return; }
    if (forceState === true) drawer.classList.remove('hidden');
    else drawer.classList.toggle('hidden');
    lucide.createIcons();
}

function updateQuickDatePills() {
    const today = getTodayStr();
    const map = {
        today: today,
        tomorrow: addDaysToDateStr(today, 1),
        after2: addDaysToDateStr(today, 2)
    };
    document.querySelectorAll('.quick-date-pill').forEach(btn => {
        const key = btn.dataset.quickdate;
        const active = state.targetScheduleDate === map[key];
        btn.className = active
            ? 'quick-date-pill px-2.5 py-1 rounded-full text-[13px] font-bold bg-[#1B4332] text-white transition'
            : 'quick-date-pill px-2.5 py-1 rounded-full text-[13px] font-semibold bg-[#F5F7F4] text-[#5A6B62] border border-[#D5DFD9] hover:text-[#143628] transition';
    });
}

function setTargetScheduleDate(dateStr) {
    if (!dateStr) return;
    state.targetScheduleDate = dateStr;
    document.getElementById('dock-target-date-input').value = dateStr;
    document.getElementById('modal-target-date-input').value = dateStr;

    const rel = getRelativeDateLabel(dateStr);
    document.getElementById('modal-confirm-btn-text').textContent = `确认排入 ${rel} 日程（并复制文案）`;
    updateQuickDatePills();
}

function handleModalTargetDateChange(val) {
    if (val) setTargetScheduleDate(val);
}

function setDrawMode(mode) {
    state.drawMode = mode;
    document.querySelectorAll('.draw-mode-btn').forEach(btn => {
        const active = btn.dataset.mode === mode;
        btn.className = active
            ? 'draw-mode-btn py-1.5 px-2 rounded-lg text-[13px] font-bold bg-[#1B4332] text-white transition'
            : 'draw-mode-btn py-1.5 px-2 rounded-lg text-[13px] font-semibold text-[#5A6B62] hover:text-[#143628] transition';
    });

    const lockCard = document.getElementById('lock-filter-card');
    if (mode === 'both') {
        lockCard.classList.add('hidden');
    } else {
        lockCard.classList.remove('hidden');
        syncDrawLockOptions();
    }
    updateDrawMetrics();
}

function handlePriorityOnlyToggle(checked) {
    state.priorityOnly = checked;
    updateDrawMetrics();
}

function syncDrawLockOptions() {
    const select = document.getElementById('lock-filter-select');
    if (!select) return;
    const scopeShows = getActiveScopeShows();

    if (state.drawMode === 'lock-show') {
        select.innerHTML = scopeShows.map(sh => {
            const globalIdx = state.shows.findIndex(s => s.id === sh.id);
            return `<option value="${sh.id}">${showNoText(globalIdx)} · ${escapeHtml(sh.title)}</option>`;
        }).join('');
        if (scopeShows.length && !scopeShows.some(s => s.id === state.lockedShowId)) {
            state.lockedShowId = scopeShows[0].id;
        }
        select.value = state.lockedShowId;
        return;
    }

    const songSet = new Set();
    scopeShows.forEach(sh => getEffectiveSetlistForShow(sh.id).forEach(s => songSet.add(s)));
    const allSongs = Array.from(songSet);

    select.innerHTML = allSongs.map(s => `<option value="${escapeHtml(s)}">《${escapeHtml(s)}》</option>`).join('');
    if (allSongs.length && !allSongs.includes(state.lockedSongName)) {
        state.lockedSongName = allSongs[0];
    }
    select.value = state.lockedSongName;
}

function handleLockSelectChange() {
    const val = document.getElementById('lock-filter-select').value;
    if (state.drawMode === 'lock-show') state.lockedShowId = val;
    else state.lockedSongName = val;
    updateDrawMetrics();
}

function getFilteredDrawPool(ignorePrioritySwitch = false) {
    const scopeShows = getActiveScopeShows();
    let pool = getAllDrawableCombos(scopeShows);

    if (state.drawMode === 'lock-song' && state.lockedSongName) {
        pool = pool.filter(c => c.song === state.lockedSongName);
    } else if (state.drawMode === 'lock-show' && state.lockedShowId) {
        pool = pool.filter(c => c.showId === state.lockedShowId);
    }

    if (!ignorePrioritySwitch && state.priorityOnly) {
        pool = pool.filter(c => c.meta.isPriority || Boolean(c.meta.highlight.trim()));
    }
    return pool;
}

function updateDrawMetrics() {
    const baseFiltered = getFilteredDrawPool(true);
    const priorityCandidates = baseFiltered.filter(c => c.meta.isPriority || Boolean(c.meta.highlight.trim()));
    const activePool = getFilteredDrawPool(false);
    const snoozedList = getActiveSnoozedCombos();

    document.getElementById('priority-pool-badge').textContent = priorityCandidates.length;
    document.getElementById('snooze-count-num').textContent = snoozedList.length;
    document.getElementById('dock-pool-badge').textContent = activePool.length;
}

function drawForSpecificDate(dateStr) {
    setTargetScheduleDate(dateStr);
    openDrawModalAndRoll();
}

function openDrawModalAndRoll() {
    const pool = getFilteredDrawPool(false);
    if (pool.length === 0) {
        if (state.priorityOnly) {
            showToast('当前「仅抽有亮点/优先曲目」已全部抽完！可点「筛选」关闭开关', 'warning');
        } else {
            showToast('当前条件下没有可抽组合啦（已发整曲/素材不足已自动排除）', 'warning');
        }
        return;
    }

    toggleDockFilterDrawer(false);
    document.getElementById('modal-target-date-input').value = state.targetScheduleDate;
    const rel = getRelativeDateLabel(state.targetScheduleDate);
    document.getElementById('modal-confirm-btn-text').textContent = `确认排入 ${rel} 日程（并复制文案）`;

    document.getElementById('draw-result-modal').classList.remove('hidden');
    rollInModal();
}

function closeDrawResultModal() {
    if (state.isRolling) return;
    document.getElementById('draw-result-modal').classList.add('hidden');
    state.currentPick = null;
}

function rollInModal() {
    if (state.isRolling) return;
    const pool = getFilteredDrawPool(false);
    if (pool.length === 0) {
        closeDrawResultModal();
        showToast('当前条件池已空！', 'warning');
        return;
    }

    state.isRolling = true;
    document.getElementById('modal-drawn-badges').classList.add('hidden');
    document.getElementById('modal-highlight-box').classList.add('hidden');

    const targetPick = pool[Math.floor(Math.random() * pool.length)];
    let tick = 0;
    const maxTicks = 12;

    const timer = setInterval(() => {
        tick++;
        const randItem = pool[Math.floor(Math.random() * pool.length)];
        document.getElementById('modal-slot-main-title').textContent =
            `${randItem.showTitle} - ${formatSongWithRequestTag(randItem.showId, randItem.song)}`;
        document.getElementById('modal-slot-sub-meta').textContent = showIndexText(randItem.showIndex);

        if (tick >= maxTicks) {
            clearInterval(timer);
            state.isRolling = false;
            state.currentPick = targetPick;
            renderModalDrawnContent(targetPick);
            updateDrawMetrics();

            // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
            if (typeof confetti === 'function') {
                confetti({
                    particleCount: 22,
                    spread: 45,
                    origin: { y: 0.45 },
                    colors: ['#1B4332', '#E76F51', '#A87C2A']
                });
            }
        }
    }, 40);
}

function renderModalDrawnContent(pick) {
    const meta = getComboMeta(pick.showId, pick.song);
    const reqInfo = getShowRequestInfo(pick.showId, pick.song);

    document.getElementById('modal-slot-main-title').textContent =
        `${pick.showTitle} - ${formatSongWithRequestTag(pick.showId, pick.song)}`;

    const subBits = [showIndexText(pick.showIndex)];
    if (isShowSpecialSong(pick.showId, pick.song)) {
        subBits.push('单场限定');
    } else if (reqInfo) {
        subBits.push(`点歌第 ${reqInfo.order} 首`);
        if (reqInfo.zone) subBits.push(`${reqInfo.zone}区`);
        if (reqInfo.isOnline) subBits.push('网选');
    }
    document.getElementById('modal-slot-sub-meta').textContent = subBits.join(' · ');

    const badgesBox = document.getElementById('modal-drawn-badges');
    if (meta.status === 'clip') {
        badgesBox.innerHTML = `
            <span class="px-2.5 py-0.5 rounded-full bg-[#DEE9F7] text-[#2F5273] border border-[#8FAAC9] text-[13px] font-extrabold flex items-center gap-1">
                <i data-lucide="scissors" class="w-3 h-3"></i>
                <span>已发过片段（可继续发整曲）</span>
            </span>
        `;
        badgesBox.classList.remove('hidden');
    } else {
        badgesBox.classList.add('hidden');
    }

    const hlBox = document.getElementById('modal-highlight-box');
    const hlText = document.getElementById('modal-highlight-text');
    const priTag = document.getElementById('modal-priority-tag');

    if (meta.isPriority || meta.highlight.trim()) {
        hlBox.classList.remove('hidden');
        if (meta.isPriority) priTag.classList.remove('hidden');
        else priTag.classList.add('hidden');

        hlText.textContent = meta.highlight.trim()
            ? meta.highlight.trim()
            : '已标记为优先发布曲目（暂未填写具体文字备注）';
    } else {
        hlBox.classList.add('hidden');
    }

    lucide.createIcons();
}

async function confirmScheduleFromModal() {
    const pick = state.currentPick;
    if (!pick) return;

    const dateStr = state.targetScheduleDate;
    if (!state.schedules[dateStr]) state.schedules[dateStr] = [];

    const meta = getComboMeta(pick.showId, pick.song);
    const exists = state.schedules[dateStr].some(
        t => t.showId === pick.showId && t.song === pick.song
    );

    if (!exists) {
        state.schedules[dateStr].unshift({
            id: genId('sch'),
            showId: pick.showId,
            showTitle: pick.showTitle,
            song: pick.song,
            logType: 'planned',
            highlightSnapshot: meta.highlight || '',
            createdAt: Date.now()
        });
    }

    const songDisplay = formatSongWithRequestTag(pick.showId, pick.song);
    const hlSuffix = meta.highlight ? `｜亮点：${meta.highlight}` : '';
    copyToClipboard(`${priorityCopyPrefix(pick.showId, pick.song)}【${dateStr} 排期】${pick.showTitle} - ${songDisplay}${hlSuffix}`);

    closeDrawResultModal();
    await saveState();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    updateDrawMetrics();
    showToast(`已排入 ${dateStr} 并复制带亮点文案！`, 'success');
}

async function markFullAndRollAgainInModal() {
    const pick = state.currentPick;
    if (!pick) return;
    updateComboMeta(pick.showId, pick.song, { status: 'full', snoozeUntil: null });
    await saveState();
    renderScheduleWorkspaceBoard();
    showToast(`《${pick.song}》已标为「已发整曲」移出池子，正在重抽...`, 'info');
    state.currentPick = null;
    rollInModal();
}

async function snoozeTwoDaysAndRollAgainInModal() {
    const pick = state.currentPick;
    if (!pick) return;
    const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
    updateComboMeta(pick.showId, pick.song, { snoozeUntil: Date.now() + twoDaysMs });
    await saveState();
    showToast(`《${pick.song}》已暂缓 2 天，正在重抽...`, 'info');
    state.currentPick = null;
    rollInModal();
}

async function markInsufficientAndRollAgainInModal() {
    const pick = state.currentPick;
    if (!pick) return;
    updateComboMeta(pick.showId, pick.song, { status: 'insufficient', snoozeUntil: null });
    await saveState();
    showToast(`《${pick.song}》已标为「素材不足」剔除，正在重抽...`, 'warning');
    state.currentPick = null;
    rollInModal();
}

function openSnoozeInspectModal() {
    const list = getActiveSnoozedCombos();
    if (list.length === 0) {
        showToast('当前没有处于 2 天暂缓冷却中的曲目', 'info');
        return;
    }
    toggleDockFilterDrawer(false);
    openHiddenLibraryFromDrawer('excluded');
    showToast(`当前有 ${list.length} 首曲目处于 2 天暂缓中，可在此一键恢复`, 'info');
}

async function setScheduleTaskComboStatus(dateStr, taskId, targetStatus) {
    const tasks = state.schedules[dateStr] || [];
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    const currentStatus = getComboMeta(task.showId, task.song).status;
    const nextStatus = currentStatus === targetStatus ? 'pending' : targetStatus;

    updateComboMeta(task.showId, task.song, { status: nextStatus, snoozeUntil: null });
    task.logType = nextStatus === 'full' ? 'full' : (nextStatus === 'clip' ? 'clip' : 'planned');

    await saveState();
    renderScheduleWorkspaceBoard();
    updateDrawMetrics();
    renderSetlistView();
    renderCalendarView();

    const msgMap = {
        full: '已标为「已发整曲」，自动移出抽签池',
        clip: '已标为「已发片段」，整曲仍在抽签池中',
        pending: '已恢复为「待发布」状态'
    };
    showToast(msgMap[nextStatus], nextStatus === 'full' ? 'success' : 'info');
}

// 旧的循环切换（待发布 → 片段 → 整曲 → 待发布），已被下面的一键打钩取代，保留备用
async function cycleScheduleTaskStatus(dateStr, taskId) {
    const tasks = state.schedules[dateStr] || [];
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    const cur = getComboMeta(task.showId, task.song).status;
    const next = cur === 'pending' ? 'clip' : (cur === 'clip' ? 'full' : 'pending');
    await setScheduleTaskComboStatus(dateStr, taskId, next);
}

// =====================================================================
// 排期卡状态键：四个都摆出来，点哪个就是哪个（todolist 不要藏）
// 点当前那一档 = 撤销回「未」；点「整」= 完成，带一下打钩动画
// =====================================================================
let schedDoneAnimTask = null;      // 本次渲染要给哪张卡放「划掉」动画

async function tapSchedStatusKey(dateStr, taskId, key) {
    if (schedSelectMode) return;   // 多选模式下状态键不响应，点行只做勾选
    const tasks = state.schedules[dateStr] || [];
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    const cur = getComboMeta(task.showId, task.song).status;
    // 只有「从未完成变已完成」才放打钩动画，撤销是安静的
    const willBeFull = (cur !== key) && key === 'full';
    schedDoneAnimTask = willBeFull ? taskId : null;

    await setScheduleTaskComboStatus(dateStr, taskId, key);
    schedDoneAnimTask = null;
}

// =====================================================================
// 排期多选删除：顶部「多选」进入，点行勾选，底部条批量删
// 删完 6 秒内可撤销（按原下标插回原位）
// =====================================================================
let schedSelectMode = false;
let schedSortMode = false;   // 排序模式：不用长按即可拖动，同日调顺序 / 跨日改期
let schedSelectedKeys = new Set();
let schedUndoSnapshot = null;
let schedUndoTimer = null;

function schedSelectionKey(dateStr, taskId) { return `${dateStr}::${taskId}`; }

function syncSchedSortToggleBtn() {
    const btn = document.getElementById('sched-sort-toggle-btn');
    if (btn) {
        btn.classList.toggle('on', schedSortMode);
        btn.title = schedSortMode ? '退出排序' : '拖动排序 / 快速改期';
        btn.innerHTML = schedSortMode
            ? '<i data-lucide="check" class="w-3 h-3"></i><span class="hidden sm:inline">完成</span>'
            : '<i data-lucide="arrow-up-down" class="w-3 h-3"></i><span class="hidden sm:inline">排序</span>';
    }
    const hint = document.getElementById('sched-sort-hint');
    if (hint) hint.classList.toggle('hidden', !schedSortMode);
    if (window.lucide) lucide.createIcons();
}

// 排序 · 多选互斥：同一行上的手势不能有两套语义
function toggleSchedSortMode(force) {
    const next = (typeof force === 'boolean') ? force : !schedSortMode;
    if (next === schedSortMode) return;
    schedSortMode = next;
    if (next && schedSelectMode) toggleSchedSelectMode(false);
    syncSchedSortToggleBtn();
    renderScheduleWorkspaceBoard();
    if (next) showToast('排序模式：拖动调顺序，拖到别的日期就是改期', 'info');
}

function syncSchedSelectToggleBtn() {
    const btn = document.getElementById('sched-select-toggle-btn');
    if (!btn) return;
    btn.classList.toggle('on', schedSelectMode);
    btn.title = schedSelectMode ? '退出多选' : '多选删除排期';
    btn.innerHTML = schedSelectMode
        ? '<i data-lucide="check" class="w-3.5 h-3.5"></i><span class="hidden sm:inline">完成</span>'
        : '<i data-lucide="list-checks" class="w-3.5 h-3.5"></i><span class="hidden sm:inline">多选</span>';
    if (window.lucide) lucide.createIcons();
}

function toggleSchedSelectMode(force) {
    const next = (typeof force === 'boolean') ? force : !schedSelectMode;
    if (next === schedSelectMode) return;
    schedSelectMode = next;
    schedSelectedKeys.clear();
    if (next) {
        // 进多选时收掉上一条撤销条，避免两条并排；并退出排序（手势互斥）
        schedUndoSnapshot = null;
        if (schedUndoTimer) { clearTimeout(schedUndoTimer); schedUndoTimer = null; }
        if (schedSortMode) {
            schedSortMode = false;
            syncSchedSortToggleBtn();
        }
    }
    syncSchedSelectToggleBtn();
    renderScheduleWorkspaceBoard();
    updateSchedSelectBar();
}

function exitSchedSelectMode() {
    toggleSchedSelectMode(false);
}

function schedRowClick(e, dateStr, taskId) {
    if (!schedSelectMode) return;
    if (e) e.stopPropagation();
    const key = schedSelectionKey(dateStr, taskId);
    if (schedSelectedKeys.has(key)) schedSelectedKeys.delete(key);
    else schedSelectedKeys.add(key);
    const picked = schedSelectedKeys.has(key);

    // 只改这一行，不整块重渲染，滚动位置不动
    document.querySelectorAll('[data-sched-task]').forEach(row => {
        if (row.dataset.schedTask !== taskId || row.dataset.schedDate !== dateStr) return;
        row.classList.toggle('is-picked', picked);
        const circle = row.querySelector('.sched-pick-circle');
        if (circle) {
            circle.classList.toggle('is-on', picked);
            circle.innerHTML = picked ? SETLIST_STATUS_DONE_SVG : '';
        }
    });
    updateSchedSelectBar();
}

function updateSchedSelectBar() {
    const bar = document.getElementById('sched-select-bar');
    if (!bar) return;
    const countEl = document.getElementById('sched-select-count');
    const undoBtn = document.getElementById('sched-select-undo-btn');
    const cancelBtn = document.getElementById('sched-select-cancel-btn');
    const delBtn = document.getElementById('sched-select-del-btn');
    const n = schedSelectedKeys.size;

    if (schedSelectMode) {
        bar.classList.remove('hidden');
        undoBtn.classList.add('hidden');
        cancelBtn.classList.remove('hidden');
        delBtn.classList.remove('hidden');
        countEl.textContent = n ? `已选 ${n} 条` : '点选要删除的排期';
        delBtn.disabled = n === 0;
        delBtn.classList.toggle('is-disabled', n === 0);
        return;
    }
    if (schedUndoSnapshot) {
        bar.classList.remove('hidden');
        undoBtn.classList.remove('hidden');
        cancelBtn.classList.add('hidden');
        delBtn.classList.add('hidden');
        countEl.textContent = `已删除 ${schedUndoSnapshot.items.length} 条`;
        return;
    }
    bar.classList.add('hidden');
}

async function removeSelectedSchedTasks() {
    const n = schedSelectedKeys.size;
    if (!n) return;
    const ok = await confirmDialog({
        title: `删除 ${n} 条排期？`,
        desc: '只从排期表里移除，曲目本身不会从歌单删掉。删完 6 秒内可以撤销。',
        confirmText: '删除'
    });
    if (!ok) return;

    const items = [];
    schedSelectedKeys.forEach(key => {
        const cut = key.indexOf('::');
        const d = key.slice(0, cut);
        const id = key.slice(cut + 2);
        const arr = state.schedules[d] || [];
        const at = arr.findIndex(t => t.id === id);
        if (at !== -1) items.push({ dateStr: d, index: at, task: arr[at] });
    });

    const byDate = {};
    items.forEach(it => { (byDate[it.dateStr] = byDate[it.dateStr] || []).push(it.task.id); });
    Object.keys(byDate).forEach(d => {
        state.schedules[d] = (state.schedules[d] || []).filter(t => !byDate[d].includes(t.id));
        if (!state.schedules[d].length) delete state.schedules[d];
    });

    schedSelectMode = false;
    schedSelectedKeys.clear();
    syncSchedSelectToggleBtn();
    await saveState();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    updateDrawMetrics();

    schedUndoSnapshot = { items };
    if (schedUndoTimer) clearTimeout(schedUndoTimer);
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    schedUndoTimer = setTimeout(() => {
        schedUndoTimer = null;
        schedUndoSnapshot = null;
        updateSchedSelectBar();
    }, 6000);
    updateSchedSelectBar();
}

async function undoSchedBatchRemove() {
    if (!schedUndoSnapshot) return;
    const items = schedUndoSnapshot.items.slice().sort((a, b) => a.index - b.index);
    items.forEach(it => {
        if (!state.schedules[it.dateStr]) state.schedules[it.dateStr] = [];
        const arr = state.schedules[it.dateStr];
        arr.splice(Math.min(it.index, arr.length), 0, it.task);
    });
    const count = items.length;
    schedUndoSnapshot = null;
    if (schedUndoTimer) { clearTimeout(schedUndoTimer); schedUndoTimer = null; }
    await saveState();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    updateDrawMetrics();
    updateSchedSelectBar();
    showToast(`已恢复 ${count} 条排期`, 'success');
}

async function removeScheduleTask(dateStr, taskId) {
    if (!state.schedules[dateStr]) return;
    const task = state.schedules[dateStr].find(t => t.id === taskId);

    const ok = await confirmDialog({
        title: task ? `移除《${task.song}》的排期？` : '移除这条排期？',
        desc: task ? `从 ${scheduleShortDate(dateStr)} 的排期里删掉这一条，曲目本身不会被移出歌单。` : '',
        confirmText: '移除'
    });
    if (!ok) return;

    state.schedules[dateStr] = state.schedules[dateStr].filter(t => t.id !== taskId);
    if (state.schedules[dateStr].length === 0) delete state.schedules[dateStr];
    await saveState();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    updateDrawMetrics();
    showToast('已移除该排期条目', 'info');
}

// =====================================================================
// 排期板：长按拖动改期（过期没发的，直接拖到后面的日子）
// =====================================================================
let scheduleDrag = null;        // { taskId, fromDate, task, ghost, row, targetDate, offsetX, offsetY }
let scheduleDragTimer = null;
let scheduleDragStart = null;   // { x, y }
let scheduleDragBound = false;

// 长按拖动判定：按住 SCHED_LONG_PRESS_MS 才浮起；期间位移超过容差就当作滚动
const SCHED_LONG_PRESS_MS = 380;
const SCHED_DRAG_TOLERANCE_PX = 14;
const SCHED_TAP_TOLERANCE_PX = 10;       // 超过这个位移就不算「轻点」，不开小卡片
const SCHED_SORT_DRAG_START_PX = 6;      // 排序模式下位移 6px 就起拖，不用长按
let scheduleDragRaf = null;
let scheduleDragTouchBlocker = null;

// 按住即锁定手势：按下瞬间把该行 touch-action 设 none，阻止浏览器抢走手势
let schedulePressRow = null;        // 当前被按住的那一行
let schedulePressAt = 0;            // 按下时刻，用来判「轻点 vs 长按」
let schedulePressMoved = false;     // 这次按下是否已经移动过（滚动 / 拖动）
let scheduleScrollOrigin = 0;       // 按下时的页面滚动位置
let scheduleScrollStartY = 0;       // 按下的 Y，用来算手动滚动距离
let scheduleManualScroll = false;   // 已判定为「想滚动」，改由我们手动滚页面
let schedulePressGuardTimer = null; // 兜底：pointerup/cancel 丢失时也要解锁

// 松手后浏览器还会补发一次 click。凡是「这次按下不是轻点」的情况（滚动 / 拖动 / 长按），
// 一律在 capture 阶段吃掉这次 click，保证小卡片只在真正的轻点时打开。
let schedClickSuppressUntil = 0;
function suppressSchedClick(ms) {
    schedClickSuppressUntil = Date.now() + (ms || 450);
}

// 松手 / 取消时统一解锁，避免 touch-action: none 残留导致那一行再也划不动
function releasePressLock() {
    if (schedulePressGuardTimer) {
        clearTimeout(schedulePressGuardTimer);
        schedulePressGuardTimer = null;
    }
    if (schedulePressRow) {
        schedulePressRow.style.touchAction = '';
        schedulePressRow = null;
    }
    scheduleManualScroll = false;
}

async function moveScheduleTaskToDate(fromDate, taskId, toDate) {
    if (!fromDate || !toDate || fromDate === toDate) return false;
    const arr = state.schedules[fromDate];
    if (!Array.isArray(arr)) return false;
    const task = arr.find(t => t.id === taskId);
    if (!task) return false;

    // 目标那天已经有这首 → 拒绝，保证全库唯一
    const targetArr = Array.isArray(state.schedules[toDate]) ? state.schedules[toDate] : [];
    if (targetArr.some(t => t.showId === task.showId && t.song === task.song)) {
        showToast(`《${task.song}》${scheduleShortDate(toDate)} 已经有了，不用挪`, 'warning');
        return false;
    }

    removeScheduleTaskFromDate(fromDate, taskId);
    if (!Array.isArray(state.schedules[toDate])) state.schedules[toDate] = [];
    state.schedules[toDate].unshift(task);
    setSongScheduledDate(task.showId, task.song, scheduleShortDate(toDate));

    await saveState();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    updateDrawMetrics();
    showToast(`《${task.song}》${scheduleShortDate(fromDate)} → ${scheduleShortDate(toDate)}`, 'success');
    return true;
}

function bindScheduleBoardDrag() {
    if (scheduleDragBound) return;
    scheduleDragBound = true;

    // capture 阶段先吃掉长按后补发的 click（比行内 onclick 更早）
    document.addEventListener('click', e => {
        if (Date.now() < schedClickSuppressUntil) {
            e.stopPropagation();
            e.preventDefault();
        }
    }, true);

    document.addEventListener('pointerdown', handleSchedulePointerDown);
    document.addEventListener('pointermove', handleSchedulePointerMove, { passive: false });
    document.addEventListener('pointerup', handleSchedulePointerUp);
    document.addEventListener('pointercancel', cancelScheduleDrag);
    document.addEventListener('contextmenu', e => {
        if (e.target.closest('[data-sched-task]')) e.preventDefault();
    });
}

function handleSchedulePointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const row = e.target.closest('[data-sched-task]');
    if (!row) return;
    if (schedSelectMode) return;              // 多选模式下不拖拽，点行只勾选
    if (e.target.closest('button')) return;   // 片段/整曲/复制/删除 按钮不参与长按

    releasePressLock();   // 清掉上一次可能残留的锁定

    // 按住即锁定：手指落下的这一刻就掐断浏览器对该手势的滚动接管
    row.style.touchAction = 'none';
    schedulePressRow = row;
    schedulePressAt = Date.now();
    schedulePressMoved = false;
    scheduleScrollOrigin = window.scrollY || 0;
    scheduleScrollStartY = e.clientY;

    scheduleDragStart = { x: e.clientX, y: e.clientY };
    if (scheduleDragTimer) clearTimeout(scheduleDragTimer);
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    scheduleDragTimer = setTimeout(() => beginScheduleDrag(row, e.clientX, e.clientY), SCHED_LONG_PRESS_MS);

    // 兜底解锁：手指划出屏幕等极端情况，1.5s 后强制放行
    if (schedulePressGuardTimer) clearTimeout(schedulePressGuardTimer);
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    schedulePressGuardTimer = setTimeout(() => {
        schedulePressGuardTimer = null;
        if (!scheduleDragTimer && !scheduleDrag) releasePressLock();
    }, 1500);
}

function handleSchedulePointerMove(e) {
    // 0) 排序模式：位移 6px 就起拖，不等长按（这一模式就是为「快捷改日期」准备的）
    if (schedSortMode && !scheduleDrag && scheduleDragTimer && scheduleDragStart) {
        const sdx = e.clientX - scheduleDragStart.x;
        const sdy = e.clientY - scheduleDragStart.y;
        if (Math.hypot(sdx, sdy) > SCHED_SORT_DRAG_START_PX) {
            schedulePressMoved = true;
            clearTimeout(scheduleDragTimer);
            scheduleDragTimer = null;
            const row = schedulePressRow;
            const sx = scheduleDragStart.x;
            const sy = scheduleDragStart.y;
            if (row) beginScheduleDrag(row, sx, sy);
            if (scheduleDrag) {
                e.preventDefault();
                updateScheduleDragGhost(e.clientX, e.clientY);
            }
        }
        return;   // 排序模式不判滚动，页面滚动交给日期卡抬头 / 行间空隙
    }

    // 1) 还在长按等待期：位移超过容差 → 判定为「想滚动」
    if (scheduleDragTimer) {
        const dx = e.clientX - scheduleDragStart.x;
        const dy = e.clientY - scheduleDragStart.y;
        if (Math.hypot(dx, dy) > SCHED_DRAG_TOLERANCE_PX) {
            schedulePressMoved = true;
            clearTimeout(scheduleDragTimer);
            scheduleDragTimer = null;
            scheduleDragStart = null;
            // 浏览器已被锁住，滚动得我们自己来（保持 touch-action: none）
            scheduleManualScroll = true;
            // 判成滚动的这一次，松手补发的 click 也必须吃掉，否则小卡片会先弹出来
            suppressSchedClick(600);
            // 不 return：切模式的这一次位移也要立刻滚出去，否则手指会「吞掉」一截
        } else {
            return;
        }
    }

    // 2) 已判定为滚动：按手指位移手动滚页面
    if (scheduleManualScroll) {
        e.preventDefault();
        const dy = e.clientY - scheduleScrollStartY;
        window.scrollTo(0, Math.max(0, scheduleScrollOrigin - dy));
        return;
    }

    // 3) 已浮起：跟随手指
    if (!scheduleDrag) return;
    e.preventDefault();
    updateScheduleDragGhost(e.clientX, e.clientY);
}

// 轻点开小卡片：从行上反查任务，不再依赖行内 onclick（click 会晚到、还会被吃掉）
function openQuickCardForRow(row, targetEl) {
    if (!row) return;
    const dateStr = row.dataset.schedDate;
    const taskId = row.dataset.schedTask;
    const task = (state.schedules[dateStr] || []).find(t => t.id === taskId);
    if (!task) return;
    // 点场次标题 → 场次卡片；点歌名/其余热区 → 歌曲小卡片（轻点判定都在 pointerup，互不打架）
    if (targetEl && targetEl.closest && targetEl.closest('[data-shc-open]')) {
        openShowQuickCardModal(task.showId);
        return;
    }
    openSongQuickCardModal(task.showId, task.song);
}

async function handleSchedulePointerUp(e) {
    const heldMs = Date.now() - schedulePressAt;

    // 1) 还在等长按：这次是「轻点 / 手抖 / 滚动」
    if (scheduleDragTimer) {
        clearTimeout(scheduleDragTimer);
        scheduleDragTimer = null;
        const start = scheduleDragStart;
        scheduleDragStart = null;
        const moved = schedulePressMoved || Boolean(start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SCHED_TAP_TOLERANCE_PX);
        const row = schedulePressRow || (e.target && e.target.closest ? e.target.closest('[data-sched-task]') : null);
        const isTap = !moved && heldMs < SCHED_LONG_PRESS_MS;
        releasePressLock();

        // 多选模式：轻点要冒泡给行上的 schedRowClick 去勾选，不能拦
        if (schedSelectMode) return;

        suppressSchedClick(450);
        if (isTap) openQuickCardForRow(row, e.target);
        return;
    }

    // 2) 没浮起也没计时器：按钮 / 非行区域 / 多选，什么都不做，
    //    也绝不能在这里抑制 click —— 否则片段/整曲这些按钮会点不动
    if (!scheduleDrag) {
        releasePressLock();
        return;
    }

    // 3) 已浮起：收尾（跨日改期 / 同档调顺序）
    const d = scheduleDrag;
    const to = d.targetDate;
    const ids = d.sortOrderIds;
    const changed = d.sortChanged;
    const song = d.task ? d.task.song : '';
    cleanupScheduleDrag();
    if (to) {
        moveScheduleTaskToDate(d.fromDate, d.taskId, to);
    } else if (schedSortMode && changed && Array.isArray(ids)) {
        commitSchedSortOrder(d.fromDate, ids, song);
    }
}

function beginScheduleDrag(row, x, y) {
    scheduleDragTimer = null;
    scheduleDragStart = null;

    const taskId = row.dataset.schedTask;
    const fromDate = row.dataset.schedDate;
    if (!taskId || !fromDate) return;
    const task = (state.schedules[fromDate] || []).find(t => t.id === taskId);
    if (!task) return;

    const rect = row.getBoundingClientRect();
    const ghost = row.cloneNode(true);
    ghost.classList.add('sched-drag-ghost');
    ghost.removeAttribute('data-sched-task');
    ghost.removeAttribute('data-sched-date');
    ghost.style.width = `${rect.width}px`;
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    document.body.appendChild(ghost);
    row.classList.add('sched-dragging');

    scheduleDrag = {
        taskId, fromDate, task, ghost, row,
        targetDate: '',
        sortOrderIds: null,   // 排序模式：松手后该写进去的同档顺序（含自己）
        sortChanged: false,
        offsetX: x - rect.left,
        offsetY: y - rect.top,
        lastX: x, lastY: y
    };

    if (navigator.vibrate) navigator.vibrate(12);

    // 浮起后重新计时：8 秒还没松手（pointerup 丢失）就强制收尾，避免 touch-action 永久残留
    if (schedulePressGuardTimer) clearTimeout(schedulePressGuardTimer);
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    schedulePressGuardTimer = setTimeout(() => {
        schedulePressGuardTimer = null;
        if (scheduleDrag) cancelScheduleDrag();
    }, 8000);

    // 拖动期间拦掉页面滚动（iOS 只有 touchmove 的非 passive preventDefault 有效）
    scheduleDragTouchBlocker = ev => { if (scheduleDrag) ev.preventDefault(); };
    document.addEventListener('touchmove', scheduleDragTouchBlocker, { passive: false });

    startScheduleAutoScroll();
}

function updateScheduleDragGhost(x, y) {
    if (!scheduleDrag) return;
    scheduleDrag.lastX = x;
    scheduleDrag.lastY = y;

    const g = scheduleDrag.ghost;
    g.style.left = `${x - scheduleDrag.offsetX}px`;
    g.style.top = `${y - scheduleDrag.offsetY}px`;

    const hit = document.elementFromPoint(x, y);
    const card = hit ? hit.closest('[data-sched-date]') : null;
    const to = card && card.dataset.schedDate !== scheduleDrag.fromDate ? card.dataset.schedDate : '';

    if (to !== scheduleDrag.targetDate) {
        scheduleDrag.targetDate = to;
        document.querySelectorAll('.sched-drop-target').forEach(el => el.classList.remove('sched-drop-target'));
        if (to && card) card.classList.add('sched-drop-target');
    }

    // 排序模式：拖在别的日期卡上就是改期；拖在同一天里则是同档调顺序
    if (!schedSortMode) return;
    if (to) {
        clearSchedSortMarks();
        scheduleDrag.sortOrderIds = null;
        scheduleDrag.sortChanged = false;
        return;
    }
    updateScheduleSortHint(x, y);
}

// 同一档（同 data-sched-rank，同一天）的行，按 DOM 顺序 —— DOM 顺序就是当前显示顺序
function getSchedRankSiblings(row) {
    if (!row || !row.parentElement) return row ? [row] : [];
    const rank = row.dataset.schedRank || '0';
    return Array.prototype.slice.call(row.parentElement.querySelectorAll('[data-sched-task]'))
        .filter(r => r.dataset.schedDate === row.dataset.schedDate && (r.dataset.schedRank || '0') === rank);
}

function clearSchedSortMarks() {
    document.querySelectorAll('.sched-sort-before, .sched-sort-after')
        .forEach(el => el.classList.remove('sched-sort-before', 'sched-sort-after'));
}

// 插入线 + 预演顺序：插到哪一行前面（追到末尾则挂在最后一行下面）
function updateScheduleSortHint(x, y) {
    const d = scheduleDrag;
    if (!d) return;
    const group = getSchedRankSiblings(d.row);
    const others = group.filter(r => r !== d.row);
    clearSchedSortMarks();
    if (others.length === 0) {
        d.sortOrderIds = null;
        d.sortChanged = false;
        return;
    }

    let beforeEl = null;
    for (let i = 0; i < others.length; i++) {
        const b = others[i].getBoundingClientRect();
        if (y < b.top + b.height / 2) { beforeEl = others[i]; break; }
    }
    if (beforeEl) beforeEl.classList.add('sched-sort-before');
    else others[others.length - 1].classList.add('sched-sort-after');

    const ids = others.map(r => r.dataset.schedTask);
    let idx = beforeEl ? ids.indexOf(beforeEl.dataset.schedTask) : ids.length;
    if (idx < 0) idx = ids.length;
    ids.splice(idx, 0, d.taskId);

    d.sortOrderIds = ids;
    d.sortChanged = ids.indexOf(d.taskId) !== group.indexOf(d.row);
}

// 把预演顺序写成 manualOrder（0..n-1），优先级仍然由 rank 主导，这里只管同档内部
async function commitSchedSortOrder(dateStr, ids, song) {
    const arr = state.schedules[dateStr];
    if (!Array.isArray(arr) || !Array.isArray(ids) || ids.length === 0) return;
    let n = 0;
    ids.forEach(id => {
        const t = arr.find(x => x.id === id);
        if (t) t.manualOrder = n++;
    });
    await saveState();
    renderScheduleWorkspaceBoard();
    showToast(`已保存《${song}》所在档的顺序`, 'success');
}

// 页面滚动发生在 window 上（#schedule-board-list 不限高、没有 overflow），
// 所以自动滚动必须滚 window，滚容器 scrollTop 是无效的
function startScheduleAutoScroll() {
    stopScheduleAutoScroll();

    const step = () => {
        if (!scheduleDrag) return;
        const y = scheduleDrag.lastY;
        const edge = 70;
        const vh = window.innerHeight;
        let dy = 0;
        if (y < edge) dy = -Math.max(4, (edge - y) / 2);
        else if (y > vh - edge) dy = Math.max(4, (y - (vh - edge)) / 2);

        if (dy !== 0) {
            const before = window.scrollY;
            window.scrollBy(0, dy);
            if (window.scrollY !== before) {
                updateScheduleDragGhost(scheduleDrag.lastX, scheduleDrag.lastY);
            }
        }
        // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
        scheduleDragRaf = requestAnimationFrame(step);
    };
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    scheduleDragRaf = requestAnimationFrame(step);
}

function stopScheduleAutoScroll() {
    if (scheduleDragRaf) cancelAnimationFrame(scheduleDragRaf);
    scheduleDragRaf = null;
}

function cleanupScheduleDrag() {
    if (scheduleDrag) {
        if (scheduleDrag.ghost && scheduleDrag.ghost.parentNode) scheduleDrag.ghost.remove();
        if (scheduleDrag.row) scheduleDrag.row.classList.remove('sched-dragging');
    }
    scheduleDrag = null;
    scheduleDragStart = null;
    if (scheduleDragTimer) {
        clearTimeout(scheduleDragTimer);
        scheduleDragTimer = null;
    }
    if (scheduleDragTouchBlocker) {
        document.removeEventListener('touchmove', scheduleDragTouchBlocker);
        scheduleDragTouchBlocker = null;
    }
    stopScheduleAutoScroll();
    releasePressLock();
    document.querySelectorAll('.sched-drop-target').forEach(el => el.classList.remove('sched-drop-target'));
    document.querySelectorAll('.sched-dragging').forEach(el => el.classList.remove('sched-dragging'));
    clearSchedSortMarks();
    // 浮起过就说明这次是拖动，松手后的 click 一律吃掉，不弹小卡片
    suppressSchedClick(700);
}

function cancelScheduleDrag() {
    cleanupScheduleDrag();
}


// =====================================================================
// 全局实时搜索补录/排期弹窗
// =====================================================================
const ALL_SHOWS_SENTINEL = '__all__';

// 主推池：与主页面「当前主推锁定」完全同源
function getBackfillFocusShowIds() {
    return (state.focusShowIds || []).filter(id => state.shows.some(s => s.id === id));
}

function diffDaysBetweenDateStrs(baseDateStr, targetDateStr) {
    const [by, bm, bd] = String(baseDateStr || '').split('-').map(Number);
    const [ty, tm, td] = String(targetDateStr || '').split('-').map(Number);
    if (!by || !bm || !bd || !ty || !tm || !td) return 0;
    const base = new Date(by, bm - 1, bd);
    const target = new Date(ty, tm - 1, td);
    return Math.round((target - base) / 86400000);
}

// 默认场次 = 主推池按「排期日与今天的天数差」循环取第 N 场
// 今天→第1场，明天→第2场，后天→第3场，第4天循环回第1场
function resolveDefaultBackfillShowIdForDate(dateStr) {
    const latestShowId = state.shows.length > 0 ? state.shows[state.shows.length - 1].id : ALL_SHOWS_SENTINEL;
    const focusIds = getBackfillFocusShowIds();

    if (state.useAllShowsPool || focusIds.length === 0) return latestShowId;

    const focusShows = state.shows.filter(s => focusIds.includes(s.id));
    if (focusShows.length === 0) return latestShowId;

    const diff = diffDaysBetweenDateStrs(getTodayStr(), dateStr);
    const idx = ((diff % focusShows.length) + focusShows.length) % focusShows.length;
    return focusShows[idx].id;
}

function updateBackfillShowPickerLabel() {
    const labelEl = document.getElementById('bf-show-picker-label');
    if (!labelEl) return;

    if (state.backfillModalShowId === ALL_SHOWS_SENTINEL) {
        labelEl.textContent = '全部场次（不筛选）';
        return;
    }
    const idx = state.shows.findIndex(s => s.id === state.backfillModalShowId);
    labelEl.textContent = idx === -1 ? '未选择场次' : `${showNoText(idx)} · ${state.shows[idx].title}`;
}

// 场次面板：可搜索 · 主推置顶 · 底部固定「全部场次」；展开时为浮层，不挤压下方曲目列表
let bfPanelOutsideClickBound = false;

// 点面板外（或按 Esc）即收起浮层；只绑一次，避免重复监听
function bindBackfillPanelOutsideClick() {
    if (bfPanelOutsideClickBound) return;
    bfPanelOutsideClickBound = true;
    document.addEventListener('click', function (e) {
        const panel = document.getElementById('bf-show-panel');
        const trigger = document.getElementById('bf-show-picker-trigger');
        if (!panel || panel.classList.contains('hidden')) return;
        const t = e.target;
        if (panel.contains(t) || (trigger && trigger.contains(t))) return;
        toggleBackfillShowPanel(false);
    });
    document.addEventListener('keydown', function (e) {
        const panel = document.getElementById('bf-show-panel');
        if (e.key === 'Escape' && panel && !panel.classList.contains('hidden')) {
            toggleBackfillShowPanel(false);
        }
    });
}

function toggleBackfillShowPanel(forceOpen) {
    const panel = document.getElementById('bf-show-panel');
    const arrow = document.getElementById('bf-show-picker-arrow');
    if (!panel) return;

    const willOpen = typeof forceOpen === 'boolean' ? forceOpen : panel.classList.contains('hidden');
    if (willOpen) {
        bindBackfillPanelOutsideClick();
        panel.classList.remove('hidden');
        panel.classList.add('flex');
        const input = document.getElementById('bf-show-search-input');
        if (input) input.value = '';
        renderBackfillShowPanelList();
        // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
        if (input) setTimeout(() => input.focus(), 30);
    } else {
        panel.classList.add('hidden');
        panel.classList.remove('flex');
    }
    if (arrow) arrow.classList.toggle('rotate-180', willOpen);
}

function renderBackfillShowPanelList() {
    const listEl = document.getElementById('bf-show-panel-list');
    const inputEl = document.getElementById('bf-show-search-input');
    if (!listEl) return;

    const kw = ((inputEl && inputEl.value) || '').trim().toLowerCase();
    const focusIds = getBackfillFocusShowIds();

    const rowHtml = sh => {
        const idx = state.shows.indexOf(sh) + 1;
        const active = state.backfillModalShowId === sh.id;
        const isFocus = focusIds.includes(sh.id);
        return `
            <button type="button" onclick="selectBackfillShow('${escapeJs(sh.id)}')" class="w-full text-left px-2.5 py-1.5 rounded-xl border flex items-center gap-1.5 transition cursor-pointer ${active ? 'bg-forest border-forest' : 'bg-white border-sage-border hover:bg-forest-mist'}">
                <span class="text-[11px] font-mono font-bold shrink-0 ${active ? 'text-white/75' : 'text-sage-muted'}">${idx}</span>
                <span class="flex-1 min-w-0 truncate text-[13px] font-bold ${active ? 'text-white' : 'text-sage-ink'}">${escapeHtml(sh.title)}</span>
                ${isFocus ? `<span class="px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${active ? 'bg-white/25 text-white' : 'bg-coral-soft text-coral'}">主推</span>` : ''}
                ${active ? '<i data-lucide="check" class="w-3.5 h-3.5 shrink-0 text-white"></i>' : ''}
            </button>`;
    };

    const hit = sh => {
        if (!kw) return true;
        const idx = state.shows.indexOf(sh) + 1;
        return `${idx} ${sh.title}`.toLowerCase().includes(kw);
    };

    const focusShows = state.shows.filter(s => focusIds.includes(s.id));
    const otherShows = state.shows.filter(s => !focusIds.includes(s.id)).slice().reverse();

    const parts = [];
    const focusRows = focusShows.filter(hit).map(rowHtml).join('');
    if (focusRows) parts.push(`<p class="text-[10.5px] font-bold text-forest/70 px-1">当前主推（${focusShows.length} 场）</p>${focusRows}`);

    const otherRows = otherShows.filter(hit).map(rowHtml).join('');
    if (otherRows) parts.push(`<p class="text-[10.5px] font-bold text-sage-muted px-1">其他场次（${otherShows.length} 场）</p>${otherRows}`);

    listEl.innerHTML = parts.length > 0
        ? parts.join('')
        : `<p class="py-4 text-center text-[12.5px] text-sage-muted">没有匹配的场次，换个关键词</p>`;

    const allBtn = document.getElementById('bf-show-all-btn');
    if (allBtn) {
        const allActive = state.backfillModalShowId === ALL_SHOWS_SENTINEL;
        allBtn.className = allActive
            ? 'w-full text-left px-2.5 py-1.5 rounded-xl border border-forest bg-forest text-[13px] font-bold text-white transition cursor-pointer flex items-center gap-1.5'
            : 'w-full text-left px-2.5 py-1.5 rounded-xl border border-sage-border bg-white hover:bg-forest-mist text-[13px] font-bold text-sage-ink transition cursor-pointer flex items-center gap-1.5';
    }

    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

function selectBackfillShow(showId) {
    if (showId !== ALL_SHOWS_SENTINEL && !state.shows.some(s => s.id === showId)) return;
    state.backfillModalShowId = showId;
    state.backfillManualShowDate = state.backfillModalDate;
    updateBackfillShowPickerLabel();
    toggleBackfillShowPanel(false);
    renderBackfillModalResults();
}

function openBackfillModalForDate(dateStr) {
    const targetDate = dateStr || getTodayStr();
    const isKnownShow = val => val === ALL_SHOWS_SENTINEL || state.shows.some(s => s.id === val);
    // 同一天内保留手动选过的场次；换了日期就按主推重新算
    const keepManual = isKnownShow(state.backfillModalShowId) && state.backfillManualShowDate === targetDate;

    state.backfillModalDate = targetDate;
    document.getElementById('backfill-modal-date-input').value = state.backfillModalDate;

    const defaultType = state.backfillModalDate < getTodayStr() ? 'full' : 'pending';
    setCalAddStatusType(defaultType);

    if (!keepManual) {
        state.backfillModalShowId = resolveDefaultBackfillShowIdForDate(targetDate);
        state.backfillManualShowDate = '';
    }
    updateBackfillShowPickerLabel();
    toggleBackfillShowPanel(false);

    document.getElementById('backfill-modal-search-input').value = '';
    clearBackfillPicks();
    document.getElementById('backfill-search-modal').classList.remove('hidden');
    renderBackfillModalResults();
    lucide.createIcons();
}

function handleBackfillModalDateChange(val) {
    if (!val) return;
    state.backfillModalDate = val;
    const defaultType = val < getTodayStr() ? 'full' : 'pending';
    setCalAddStatusType(defaultType);

    if (state.backfillManualShowDate === val) return;

    state.backfillModalShowId = resolveDefaultBackfillShowIdForDate(val);
    state.backfillManualShowDate = '';
    updateBackfillShowPickerLabel();

    const panel = document.getElementById('bf-show-panel');
    if (panel && !panel.classList.contains('hidden')) renderBackfillShowPanelList();
    renderBackfillModalResults();
}

function setCalAddStatusType(type) {
    state.calAddStatusType = type;
    document.querySelectorAll('.cal-add-type-btn').forEach(btn => {
        const active = btn.dataset.caltype === type;
        if (!active) {
            btn.className = 'cal-add-type-btn py-1.5 px-2 rounded-lg text-[13px] font-semibold text-sage-muted hover:text-sage-ink transition';
        } else if (type === 'full') {
            btn.className = 'cal-add-type-btn py-1.5 px-2 rounded-lg text-[13px] font-bold bg-emeraldok text-white transition';
        } else if (type === 'clip') {
            btn.className = 'cal-add-type-btn py-1.5 px-2 rounded-lg text-[13px] font-bold bg-sky-600 text-white transition';
        } else {
            btn.className = 'cal-add-type-btn py-1.5 px-2 rounded-lg text-[13px] font-bold bg-coral text-white transition';
        }
    });
}

function renderBackfillModalResults() {
    const kw = (document.getElementById('backfill-modal-search-input').value || '').trim().toLowerCase();
    const container = document.getElementById('backfill-modal-results-list');

    const lockedShowId = state.backfillModalShowId;
    const isAllShows = !lockedShowId || lockedShowId === ALL_SHOWS_SENTINEL;

    const matches = [];
    state.shows.forEach((sh, idx) => {
        if (!isAllShows && sh.id !== lockedShowId) return;
        const songs = getEffectiveSetlistForShow(sh.id);
        songs.forEach(song => {
            const songDisplay = formatSongWithRequestTag(sh.id, song);
            const label = (isAllShows
                ? `${showNoText(idx)} ${sh.title} ${songDisplay}`
                : songDisplay).toLowerCase();
            if (!kw || label.includes(kw)) {
                matches.push({
                    showId: sh.id,
                    showIndex: getShowDisplayNo(idx),
                    showTitle: sh.title,
                    song,
                    songDisplay,
                    meta: getComboMeta(sh.id, song)
                });
            }
        });
    });

    // 单场模式 → 小方块网格；全部场次模式 → 维持整行（跨场次对比需要看清是"哪一场的哪首"）
    container.className = isAllShows
        ? 'flex-1 min-h-0 overflow-y-auto flex flex-col gap-1.5 pr-0.5'
        : 'flex-1 min-h-0 overflow-y-auto grid grid-cols-3 sm:grid-cols-4 gap-1.5 pr-0.5 content-start';

    if (matches.length === 0) {
        const emptyTip = isAllShows
            ? '未搜索到匹配组合，请换个关键词'
            : '本场没有匹配的曲目，换个歌名或切换场次试试';
        container.innerHTML = `<div class="col-span-full py-5 text-center text-[13px] text-sage-muted bg-sage-tint/60 rounded-xl">${emptyTip}</div>`;
        return;
    }

    // 单场模式下一场最多四十来首，不设截断；全部场次模式仍保留 40 条上限
    const limit = isAllShows ? 40 : 200;
    const sliced = matches.slice(0, limit);
    container.innerHTML = sliced.map(item => isAllShows
        ? buildBackfillRowHtml(item)
        : buildBackfillChipHtml(item)
    ).join('') + (matches.length > limit
        ? `<p class="col-span-full text-center text-[11.5px] text-sage-muted py-1">已显示前 ${limit} 条，输入更精确关键词可缩小范围</p>`
        : '');

    updateBackfillPickBar();
}

const BF_CHIP_BASE_CLS = 'w-full min-w-0 flex items-center gap-1 px-1.5 py-1.5 rounded-lg border transition cursor-pointer text-left';
const BF_CHIP_NAME_BASE_CLS = 'flex-1 min-w-0 truncate text-[11.5px] font-extrabold';

// 方块样式三档（渲染与就地更新共用，避免两处跑偏）
function getBackfillChipStatusParts(status) {
    if (status === 'full') {
        return { boxCls: 'bg-emeraldok/10 border-emeraldok/40 hover:bg-emeraldok/15', textCls: 'text-emeraldok', markCls: 'text-emeraldok', mark: '✓' };
    }
    if (status === 'clip') {
        return { boxCls: 'bg-sky-600/10 border-sky-600/40 hover:bg-sky-600/15', textCls: 'text-sky-700', markCls: 'text-sky-600', mark: '◐' };
    }
    return { boxCls: 'bg-sage-tint/70 border-sage-border hover:bg-forest-mist', textCls: 'text-sage-ink', markCls: 'text-sage-muted', mark: '＋' };
}

// 整行模式（全部场次）右侧文字徽章
function getBackfillRowStatusParts(status) {
    if (status === 'full') return { cls: 'text-[11.5px] text-emeraldok font-bold', text: '已整曲' };
    if (status === 'clip') return { cls: 'text-[11.5px] text-sky-600 font-bold', text: '已片段' };
    return { cls: 'text-[11.5px] text-sage-muted', text: '待发' };
}

// 把「[点歌3·A区·网选] 《歌名》」拆成 歌名 + 小角标，完整前缀丢进 title
function getBackfillChipViewModel(showId, song) {
    let tag = '';
    if (isShowSpecialSong(showId, song)) {
        tag = '限';
    } else {
        const info = getShowRequestInfo(showId, song);
        if (info) tag = `点${info.order}`;
    }
    return { name: song, tag, full: formatSongWithRequestTag(showId, song) };
}

function buildBackfillChipHtml(item) {
    const vm = getBackfillChipViewModel(item.showId, item.song);
    const st = getBackfillChipStatusParts(item.meta.status);
    const tagHtml = vm.tag
        ? `<span class="shrink-0 text-[9.5px] font-extrabold text-coral bg-coral/10 rounded px-1 leading-[1.5]">${escapeHtml(vm.tag)}</span>`
        : '';
    const pickedCls = isBackfillPicked(item.showId, item.song) ? ' bf-picked' : '';
    const scheduledDot = isSongScheduledOnDate(item.showId, item.song, state.backfillModalDate)
        ? '<span class="shrink-0 w-1.5 h-1.5 rounded-full bg-coral" title="当天已排"></span>'
        : '';
    return `
        <button type="button" data-bf-show="${escapeHtml(item.showId)}" data-bf-song="${escapeHtml(item.song)}" data-bf-chip onclick="toggleBackfillPick('${escapeJs(item.showId)}', '${escapeJs(item.song)}')" title="${escapeHtml(vm.full)}${isSongScheduledOnDate(item.showId, item.song, state.backfillModalDate) ? '（当天已排）' : ''}" class="${BF_CHIP_BASE_CLS} ${st.boxCls}${pickedCls} active:scale-95">
            <span data-bf-chip-name class="${BF_CHIP_NAME_BASE_CLS} ${st.textCls}">${escapeHtml(vm.name)}</span>
            ${tagHtml}
            ${scheduledDot}
            <span data-bf-chip-mark class="shrink-0 text-[11px] font-extrabold ${st.markCls}">${st.mark}</span>
        </button>
    `;
}

function buildBackfillRowHtml(item) {
    const badge = getBackfillRowStatusParts(item.meta.status);
    const pickedCls = isBackfillPicked(item.showId, item.song) ? ' bf-picked' : '';
    return `
        <button data-bf-show="${escapeHtml(item.showId)}" data-bf-song="${escapeHtml(item.song)}" onclick="toggleBackfillPick('${escapeJs(item.showId)}', '${escapeJs(item.song)}')" class="w-full text-left px-3 py-2 rounded-xl bg-sage-tint/70 hover:bg-forest-mist border border-sage-border flex items-center justify-between gap-2 transition cursor-pointer${pickedCls}">
            <div class="min-w-0">
                <p class="text-[13px] font-extrabold text-sage-ink truncate">${escapeHtml(item.showTitle)} - ${escapeHtml(item.songDisplay)}</p>
                <p class="text-[11.5px] text-sage-muted truncate">${showIndexText(item.showIndex)}</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
                <span data-bf-badge class="${badge.cls}">${badge.text}</span>
                <span class="px-2.5 py-0.5 rounded-full bg-forest text-white text-[11.5px] font-bold">+ 选入</span>
            </div>
        </button>
    `;
}

// =====================================================================
// 先选后确认：勾选只存内存，确认时才写库（同天同曲天然互斥）
// =====================================================================
let bfPicks = [];

function isBackfillPicked(showId, song) {
    return bfPicks.some(p => p.showId === showId && p.song === song);
}

function isSongScheduledOnDate(showId, song, dateStr) {
    const arr = state.schedules[dateStr];
    return Array.isArray(arr) && arr.some(t => t.showId === showId && t.song === song);
}

function toggleBackfillPick(showId, song) {
    const idx = bfPicks.findIndex(p => p.showId === showId && p.song === song);
    if (idx >= 0) {
        bfPicks.splice(idx, 1);
    } else {
        const sh = state.shows.find(s => s.id === showId);
        bfPicks.push({ showId, song, showTitle: sh ? sh.title : '' });
    }
    syncBackfillPickVisual();
    updateBackfillPickBar();
}

// 只切描边，不重渲列表：滚动位置与状态底色全部保留
function syncBackfillPickVisual() {
    const list = document.getElementById('backfill-modal-results-list');
    if (!list) return;
    list.querySelectorAll('[data-bf-show]').forEach(btn => {
        const on = isBackfillPicked(btn.dataset.bfShow, btn.dataset.bfSong);
        btn.classList.toggle('bf-picked', on);
    });
}

function updateBackfillPickBar() {
    const bar = document.getElementById('bf-pick-bar');
    if (!bar) return;
    const n = bfPicks.length;
    bar.classList.toggle('hidden', n === 0);
    if (n === 0) {
        const namesEl = document.getElementById('bf-pick-names');
        if (namesEl) namesEl.innerHTML = '';
        return;
    }

    const countEl = document.getElementById('bf-pick-count');
    if (countEl) countEl.textContent = `${n} 首`;

    const namesEl = document.getElementById('bf-pick-names');
    if (namesEl) {
        namesEl.innerHTML = bfPicks.map((p, i) => `
            <button type="button" onclick="removeBackfillPick(${i})" title="移出 ${escapeHtml(p.song)}" class="bf-pick-chip">
                <span class="bf-pick-chip-name">${escapeHtml(p.song)}</span>
                <span class="bf-pick-chip-x">×</span>
            </button>
        `).join('');
    }

    const dateStr = state.backfillModalDate || '';
    const short = dateStr ? `${dateStr.slice(5, 7)}/${dateStr.slice(8, 10)}` : '';
    const confirmBtn = document.getElementById('bf-pick-confirm');
    if (confirmBtn) confirmBtn.textContent = short ? `确认排入 ${short}` : '确认排入';
}

function removeBackfillPick(index) {
    if (!Number.isInteger(index) || index < 0 || index >= bfPicks.length) return;
    bfPicks.splice(index, 1);
    syncBackfillPickVisual();
    updateBackfillPickBar();
}

function clearBackfillPicks() {
    bfPicks = [];
    syncBackfillPickVisual();
    updateBackfillPickBar();
}

// 关闭弹窗即丢弃未确认的勾选
function closeBackfillModal() {
    document.getElementById('backfill-search-modal').classList.add('hidden');
    toggleBackfillShowPanel(false);
    clearBackfillPicks();
}

// 跨天查重：这首歌是否已经排在别的日期
function findScheduledElsewhere(showId, song, exceptDate) {
    for (const d of Object.keys(state.schedules)) {
        if (d === exceptDate) continue;
        const arr = state.schedules[d];
        if (!Array.isArray(arr)) continue;
        const hit = arr.find(t => t.showId === showId && t.song === song);
        if (hit) return { date: d, task: hit };
    }
    return null;
}

function removeScheduleTaskFromDate(dateStr, taskId) {
    const arr = state.schedules[dateStr];
    if (!Array.isArray(arr)) return;
    const rest = arr.filter(t => t.id !== taskId);
    if (rest.length === 0) delete state.schedules[dateStr];
    else state.schedules[dateStr] = rest;
}

function scheduleShortDate(dateStr) {
    return dateStr ? `${dateStr.slice(5, 7)}/${dateStr.slice(8, 10)}` : '';
}

// 过期且仍未发布 → 逾期（标片段/整曲后立即恢复正常配色）
function isScheduleTaskOverdue(dateStr, meta) {
    if (!dateStr) return false;
    if (dateStr >= getTodayStr()) return false;
    return meta.status !== 'full' && meta.status !== 'clip';
}

// 排入类型对歌曲状态的副作用（pending 不动状态）
function applyComboStatusForScheduleType(showId, song, type, meta) {
    if (type === 'full') {
        updateComboMeta(showId, song, { status: 'full', snoozeUntil: null });
    } else if (type === 'clip' && meta.status !== 'full') {
        updateComboMeta(showId, song, { status: 'clip', snoozeUntil: null });
    }
}

// 唯一写入入口：弹窗确认 / 歌单批量排期 / 拖动改期都走这里
// 规则：同一天只有一条；跨天只允许「旧日期已过期」时自动搬过来，未过期则拦住
// type: 'pending'(未来排期, 不改歌曲状态) | 'clip' | 'full'
function writeScheduleEntryToDate(showId, song, dateStr, type) {
    const showObj = state.shows.find(s => s.id === showId);
    if (!showObj || !dateStr) return { added: 0, skipped: 1, moved: 0, blocked: 0 };

    if (!Array.isArray(state.schedules[dateStr])) state.schedules[dateStr] = [];

    const logType = type === 'pending' ? 'planned' : type;
    const meta = getComboMeta(showId, song);

    // 1) 同一天已有 → 只更新状态，不新增第二行
    const sameDay = state.schedules[dateStr].find(t => t.showId === showId && t.song === song);
    if (sameDay) {
        sameDay.logType = logType;
        applyComboStatusForScheduleType(showId, song, type, meta);
        return { added: 0, skipped: 1, moved: 0, blocked: 0 };
    }

    const short = scheduleShortDate(dateStr);

    // 2) 跨天已有 → 过期则搬过来（保留 id / 亮点快照），未过期则拦住
    const other = findScheduledElsewhere(showId, song, dateStr);
    if (other) {
        if (other.date >= getTodayStr()) {
            return { added: 0, skipped: 0, moved: 0, blocked: 1, atDate: other.date };
        }
        removeScheduleTaskFromDate(other.date, other.task.id);
        other.task.logType = logType;
        state.schedules[dateStr].unshift(other.task);
        applyComboStatusForScheduleType(showId, song, type, meta);
        setSongScheduledDate(showId, song, short);
        return { added: 1, skipped: 0, moved: 1, blocked: 0, fromDate: other.date };
    }

    // 3) 全新排入
    state.schedules[dateStr].unshift({
        id: genId('sch'),
        showId,
        showTitle: showObj.title,
        song,
        logType,
        highlightSnapshot: meta.highlight || '',
        createdAt: Date.now()
    });
    applyComboStatusForScheduleType(showId, song, type, meta);
    setSongScheduledDate(showId, song, short);
    return { added: 1, skipped: 0, moved: 0, blocked: 0 };
}

async function confirmBackfillPicks() {
    if (bfPicks.length === 0) return;

    const dateStr = state.backfillModalDate;
    const type = state.calAddStatusType;
    const short = dateStr ? `${dateStr.slice(5, 7)}/${dateStr.slice(8, 10)}` : dateStr;

    let added = 0, skipped = 0, moved = 0;
    const blockedAt = [];
    bfPicks.forEach(p => {
        const r = writeScheduleEntryToDate(p.showId, p.song, dateStr, type);
        if (r.moved) moved++;
        else if (r.added) added++;
        if (r.skipped) skipped++;
        if (r.blocked) blockedAt.push({ song: p.song, atDate: r.atDate });
    });

    bfPicks = [];
    updateBackfillPickBar();

    await saveState();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    updateDrawMetrics();
    closeBackfillModal();

    const parts = [];
    if (added > 0) parts.push(`已排入 ${added} 首`);
    if (moved > 0) parts.push(`${moved} 首从过期日期挪来`);
    if (skipped > 0) parts.push(`${skipped} 首本来就在这天`);
    if (blockedAt.length > 0) {
        const dates = Array.from(new Set(blockedAt.map(b => b.atDate))).map(scheduleShortDate).join('、');
        parts.push(`${blockedAt.length} 首已排在 ${dates}（未过期）`);
    }

    if (parts.length === 0) return;
    const tone = added + moved > 0 ? 'success' : (blockedAt.length > 0 ? 'warning' : 'info');
    showToast(`${parts.join('，')}${added + moved > 0 ? `（${short}）` : ''}`, tone);
}

// 历史脏数据清理：同一天内同场次同曲只留一条（保留最新状态），幂等
function dedupeAllSchedules() {
    let removed = 0;
    Object.keys(state.schedules).forEach(d => {
        const arr = state.schedules[d];
        if (!Array.isArray(arr) || arr.length < 2) return;

        const seen = new Map();
        const kept = [];
        arr.forEach(t => {
            const key = `${t.showId || ''}\u0001${t.song || ''}`;
            const first = seen.get(key);
            if (!first) {
                seen.set(key, t);
                kept.push(t);
                return;
            }
            // 后来的（更新）覆盖状态，条目位置仍保留在最早那条上
            if (t.logType) first.logType = t.logType;
            if (!first.highlightSnapshot && t.highlightSnapshot) first.highlightSnapshot = t.highlightSnapshot;
            removed++;
        });

        state.schedules[d] = kept;
        if (kept.length === 0) delete state.schedules[d];
    });

    // 第二阶段：跨天唯一 —— 同一场次同一首只保留在最早的那一天，后面几天整条删掉
    const seenCrossDay = new Set();
    Object.keys(state.schedules).sort().forEach(d => {
        const arr = state.schedules[d];
        if (!Array.isArray(arr)) return;

        const kept = [];
        arr.forEach(t => {
            const key = `${t.showId || ''}\u0001${t.song || ''}`;
            if (seenCrossDay.has(key)) {
                removed++;
                return;
            }
            seenCrossDay.add(key);
            kept.push(t);
        });

        if (kept.length === 0) delete state.schedules[d];
        else if (kept.length !== arr.length) state.schedules[d] = kept;
    });

    return removed;
}

// 历史脏数据清理：删除重复的「空日期空壳场次」（幂等）
// 口径：date 非有效 YYYY-MM-DD、showId 在全库结构中零引用、title 与前序保留场次 trim 后完全相同 → 删靠后者
function pruneDuplicateShellShows() {
    if (!Array.isArray(state.shows) || state.shows.length < 2) return 0;
    const isValidDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d + 'T00:00:00').getTime());
    // 序列化排除 state.shows 自身，检查 showId 是否仍被其它持久结构引用（含 schedules/comboMeta/songScheduleDates 等键）
    const otherRefs = JSON.stringify({
        schedules: state.schedules || {},
        showOverrides: state.showOverrides || {},
        showSpecials: state.showSpecials || {},
        showRequests: state.showRequests || {},
        comboMeta: state.comboMeta || {},
        showNotes: state.showNotes || {},
        showCasualNotes: state.showCasualNotes || {},
        songScheduleDates: state.songScheduleDates || {},
        highlightOrder: state.highlightOrder || {},
        pendingHighlights: state.pendingHighlights || {},
        focusShowIds: state.focusShowIds || []
    });
    const seenTitles = new Set();
    const prunedIds = [];
    const kept = [];
    state.shows.forEach(sh => {
        if (!sh || typeof sh !== 'object') { kept.push(sh); return; }
        const t = String(sh.title || '').trim();
        const id = String(sh.id || '');
        const isShell = !isValidDate(String(sh.date || '').trim()) && t && id && !otherRefs.includes(id);
        if (isShell && seenTitles.has(t)) {
            prunedIds.push(id);
            return;
        }
        if (t) seenTitles.add(t);
        kept.push(sh);
    });
    if (prunedIds.length === 0) return 0;
    state.shows = kept;
    const prunedSet = new Set(prunedIds);
    if (Array.isArray(state.focusShowIds)) {
        state.focusShowIds = state.focusShowIds.filter(id => !prunedSet.has(id));
    }
    if (prunedSet.has(state.selectedSetlistShowId)) {
        state.selectedSetlistShowId = state.shows.length ? state.shows[state.shows.length - 1].id : '';
    }
    if (prunedSet.has(state.selectedNotesShowId)) {
        state.selectedNotesShowId = state.shows.length ? state.shows[state.shows.length - 1].id : '';
    }
    if (prunedSet.has(state.lockedShowId)) state.lockedShowId = '';
    if (prunedSet.has(state.backfillModalShowId)) state.backfillModalShowId = '';
    return prunedIds.length;
}

// =====================================================================
// 视图 2：当日记录 / 散场速记逻辑 (Tab: notes)
// =====================================================================
function renderNotesView() {
    const showSel = document.getElementById('notes-show-select');
    if (!state.shows.length) return;

    if (!state.shows.some(s => s.id === state.selectedNotesShowId)) {
        state.selectedNotesShowId = state.shows[state.shows.length - 1].id;
    }

    showSel.innerHTML = state.shows.map((sh, idx) =>
        `<option value="${sh.id}">${showNoText(idx)} · ${escapeHtml(sh.title)}</option>`
    ).join('');
    showSel.value = state.selectedNotesShowId;

    document.getElementById('notes-freeform-textarea').value = state.showNotes[state.selectedNotesShowId] || '';
    const casualEl = document.getElementById('notes-casual-jotting-textarea');
    if (casualEl) casualEl.value = state.showCasualNotes[state.selectedNotesShowId] || '';

    collapseSingleSongEditor();
    renderNotesSavedHighlightsList();
}

function handleNotesShowChange() {
    state.selectedNotesShowId = document.getElementById('notes-show-select').value;
    if (state.selectedNotesShowId) saveShowSelectionPref({ notesShowId: state.selectedNotesShowId });
    state.selectedNotesSong = '';
    renderNotesView();
}

function stepNotesShow(delta) {
    const idx = state.shows.findIndex(s => s.id === state.selectedNotesShowId);
    if (idx === -1) return;
    const next = Math.max(0, Math.min(state.shows.length - 1, idx + delta));
    state.selectedNotesShowId = state.shows[next].id;
    saveShowSelectionPref({ notesShowId: state.selectedNotesShowId });
    state.selectedNotesSong = '';
    renderNotesView();
}

function expandSingleSongEditor() {
    const card = document.getElementById('notes-single-song-editor-card');
    if (card) card.classList.remove('hidden');
}

function collapseSingleSongEditor() {
    const card = document.getElementById('notes-single-song-editor-card');
    if (card) card.classList.add('hidden');
}

function loadSelectedNotesSongEditor() {
    const showId = state.selectedNotesShowId;
    const song = state.selectedNotesSong;
    if (!showId || !song) return;

    const meta = getComboMeta(showId, song);
    document.getElementById('notes-editing-song-title').textContent = formatSongWithRequestTag(showId, song);
    document.getElementById('notes-highlight-input').value = meta.highlight || '';
    document.getElementById('notes-priority-checkbox').checked = Boolean(meta.isPriority);
    renderSingleSongAliasChips();
}

async function saveCurrentSongHighlight() {
    const showId = state.selectedNotesShowId;
    const song = state.selectedNotesSong;
    if (!showId || !song) return;

    const highlight = document.getElementById('notes-highlight-input').value.trim();
    const isPriority = document.getElementById('notes-priority-checkbox').checked;

    updateComboMeta(showId, song, { highlight, isPriority });
    await saveState();

    collapseSingleSongEditor();
    renderNotesSavedHighlightsList();
    updateDrawMetrics();
    showToast(`已保存《${song}》动态`, 'success');
}

// =====================================================================
// 当日记录 → 已记录动态：长按进多选，批量清除「亮点 + 优先标记」
// 只清这两项，不动发布状态（片段 / 整曲 / 不足），也不把歌移出歌单
// =====================================================================
let notesSelectState = { active: false, showId: '', songs: [] };
const NOTES_LONG_PRESS_MS = 450;
const NOTES_PRESS_TOLERANCE_PX = 12;
let notesPressTimer = null;
let notesPressStart = null;
let notesLongPressFired = false;
let notesLongPressBound = false;

function renderNotesSavedHighlightsList() {
    const showId = state.selectedNotesShowId;
    const songs = getEffectiveSetlistForShow(showId);
    const container = document.getElementById('notes-saved-highlights-list');
    if (!container) return;

    // 切了场次：多选态就地作废，避免跨场次误删
    if (notesSelectState.active && notesSelectState.showId !== showId) {
        notesSelectState = { active: false, showId: '', songs: [] };
        const bar = document.getElementById('notes-select-bar');
        if (bar) bar.classList.add('hidden');
    }

    const highlightedSongs = songs.filter(s => {
        const m = getComboMeta(showId, s);
        return m.isPriority || Boolean(m.highlight.trim());
    });

    const clearAllBtn = document.getElementById('notes-clear-all-btn');
    if (clearAllBtn) clearAllBtn.classList.toggle('hidden', highlightedSongs.length === 0);

    if (highlightedSongs.length === 0) {
        container.innerHTML = `<div class="py-4 text-center text-[12px] text-sage-muted bg-white">本场暂无单曲动态，点右上角「搜索歌曲」即可添加</div>`;
        return;
    }

    const selectable = notesSelectState.active;

    container.innerHTML = highlightedSongs.map(s => {
        const m = getComboMeta(showId, s);
        const noteText = (m.highlight || '').trim();
        const picked = selectable && notesSelectState.songs.includes(s);
        return `
            <div data-notes-row="${escapeHtml(s)}" onclick="onNotesRowClick('${escapeJs(s)}')" class="px-3 py-2 bg-white hover:bg-forest-mist/45 flex ${selectable ? 'items-center' : 'items-baseline'} justify-between gap-2.5 cursor-pointer transition${picked ? ' notes-row-picked' : ''}">
                <div class="min-w-0 flex-1 flex ${selectable ? 'items-center' : 'items-baseline'} gap-2 flex-wrap">
                    ${selectable ? `<span data-notes-check class="setlist-pick-circle${picked ? ' on' : ''}">${SETLIST_CHECK_SVG}</span>` : ''}
                    <span class="text-[12.5px] font-extrabold text-forest shrink-0">
                        ${escapeHtml(s)}${m.isPriority ? ' 🔥' : ''}
                    </span>
                    <span class="text-[12px] font-normal text-sage-ink break-words">
                        ${escapeHtml(noteText || '已标优先发')}
                    </span>
                </div>
                ${selectable ? '' : '<span class="text-[11px] text-sage-muted shrink-0">编辑</span>'}
            </div>
        `;
    }).join('');

    bindNotesListLongPress(container);
}

// 长按委托：容器只绑一次，innerHTML 重绘后监听依然有效
function bindNotesListLongPress(container) {
    const el = container || document.getElementById('notes-saved-highlights-list');
    if (!el || notesLongPressBound) return;
    notesLongPressBound = true;

    const resetTimer = () => {
        if (notesPressTimer) {
            clearTimeout(notesPressTimer);
            notesPressTimer = null;
        }
        notesPressStart = null;
    };

    el.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const row = e.target.closest && e.target.closest('[data-notes-row]');
        if (!row) return;
        notesLongPressFired = false;   // 每次按下先清，防止上一次的标记吞掉这次点击
        notesPressStart = { x: e.clientX, y: e.clientY };
        if (notesPressTimer) clearTimeout(notesPressTimer);
        // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
        notesPressTimer = setTimeout(() => {
            notesPressTimer = null;
            notesLongPressFired = true;
            if (navigator.vibrate) navigator.vibrate(10);
            enterNotesSelectMode(row.dataset.notesRow);
        }, NOTES_LONG_PRESS_MS);
    });

    el.addEventListener('pointermove', e => {
        if (!notesPressTimer || !notesPressStart) return;
        const dx = e.clientX - notesPressStart.x;
        const dy = e.clientY - notesPressStart.y;
        if (Math.hypot(dx, dy) > NOTES_PRESS_TOLERANCE_PX) resetTimer();
    });

    el.addEventListener('pointerup', resetTimer);
    el.addEventListener('pointercancel', () => { resetTimer(); notesLongPressFired = false; });
}

function enterNotesSelectMode(song) {
    const showId = state.selectedNotesShowId;
    if (!showId) return;
    if (notesSelectState.active) {
        toggleNotesSelectRow(song);
        return;
    }
    notesSelectState = { active: true, showId, songs: song ? [song] : [] };
    renderNotesSavedHighlightsList();
    updateNotesSelectBar();
}

function exitNotesSelectMode(silent = false) {
    notesSelectState = { active: false, showId: '', songs: [] };
    const bar = document.getElementById('notes-select-bar');
    if (bar) bar.classList.add('hidden');
    if (!silent) renderNotesSavedHighlightsList();
}

function toggleNotesSelectRow(song) {
    if (!notesSelectState.active) return;
    const i = notesSelectState.songs.indexOf(song);
    if (i === -1) notesSelectState.songs.push(song);
    else notesSelectState.songs.splice(i, 1);
    syncNotesSelectRows();
    updateNotesSelectBar();
}

// 只切 class，不重渲列表，滚动位置不丢
function syncNotesSelectRows() {
    const container = document.getElementById('notes-saved-highlights-list');
    if (!container) return;
    const rows = container.querySelectorAll('[data-notes-row]');
    for (const row of rows) {
        const on = notesSelectState.songs.includes(row.dataset.notesRow);
        row.classList.toggle('notes-row-picked', on);
        const circle = row.querySelector('[data-notes-check]');
        if (circle) circle.classList.toggle('on', on);
    }
}

// 行点击：多选态 = 勾选；普通态 = 打开编辑；长按后紧跟的那次点击直接忽略
function onNotesRowClick(song) {
    if (notesLongPressFired) {
        notesLongPressFired = false;
        return;
    }
    if (notesSelectState.active) {
        toggleNotesSelectRow(song);
        return;
    }
    quickPickNotesSong(song);
}

function toggleNotesSelectAll() {
    const container = document.getElementById('notes-saved-highlights-list');
    if (!container) return;
    const rows = container.querySelectorAll('[data-notes-row]');
    const all = [];
    for (const row of rows) all.push(row.dataset.notesRow);
    notesSelectState.songs = notesSelectState.songs.length === all.length ? [] : all;
    syncNotesSelectRows();
    updateNotesSelectBar();
}

function updateNotesSelectBar() {
    const bar = document.getElementById('notes-select-bar');
    if (!bar) return;
    const n = notesSelectState.songs.length;
    bar.classList.toggle('hidden', !notesSelectState.active);

    const cnt = document.getElementById('notes-select-count');
    if (cnt) cnt.textContent = `已选 ${n} 条`;
    const del = document.getElementById('notes-select-del-btn');
    if (del) del.disabled = n === 0;
}

async function bulkClearNotesHighlights() {
    const showId = state.selectedNotesShowId;
    const songs = [...notesSelectState.songs];
    if (!showId || songs.length === 0) {
        showToast('先勾选要清除的动态', 'info');
        return;
    }

    const ok = await confirmDialog({
        title: `清除 ${songs.length} 条动态？`,
        desc: `${summarizeSongNames(songs)}。只清掉亮点文字与优先标记，歌还在歌单里，发布状态（片段/整曲/不足）不受影响。`,
        confirmText: '清除',
        danger: true
    });
    if (!ok) return;

    songs.forEach(s => {
        updateComboMeta(showId, s, { highlight: '', isPriority: false });
        syncTaskHighlightSnapshots(showId, s, '');
    });
    await saveState();

    exitNotesSelectMode(true);
    renderNotesSavedHighlightsList();
    renderSetlistView();
    updateDrawMetrics();
    showToast(`已清除 ${songs.length} 条动态`, 'info');
}

// 清空本场全部动态：含已不在当前歌单里的历史元数据，只 patch 两个字段
async function clearAllNotesHighlights() {
    const showId = state.selectedNotesShowId;
    if (!showId) return;

    const targets = new Set();
    getEffectiveSetlistForShow(showId).forEach(s => targets.add(s));
    const prefix = `${showId}::`;
    Object.keys(state.comboMeta).forEach(k => {
        if (!k.startsWith(prefix)) return;
        const m = state.comboMeta[k];
        if (!m) return;
        if (m.isPriority || (m.highlight || '').trim()) targets.add(k.slice(prefix.length));
    });

    const list = [...targets].filter(s => {
        const m = getComboMeta(showId, s);
        return m.isPriority || Boolean((m.highlight || '').trim());
    });

    if (list.length === 0) {
        showToast('本场没有可清空的动态', 'info');
        return;
    }

    const ok = await confirmDialog({
        title: `清空本场 ${list.length} 条动态？`,
        desc: `${summarizeSongNames(list)}。清掉全部亮点文字与优先标记，歌单本身与发布状态都不受影响。`,
        confirmText: '全部清空',
        danger: true
    });
    if (!ok) return;

    list.forEach(s => {
        updateComboMeta(showId, s, { highlight: '', isPriority: false });
        syncTaskHighlightSnapshots(showId, s, '');
    });
    await saveState();

    exitNotesSelectMode(true);
    renderNotesSavedHighlightsList();
    renderSetlistView();
    updateDrawMetrics();
    showToast(`已清空 ${list.length} 条动态`, 'success');
}

function quickPickNotesSong(songName) {
    state.selectedNotesSong = songName;
    loadSelectedNotesSongEditor();
    expandSingleSongEditor();
}

let casualJottingSaveTimer = null;
let setlistCasualDebounceTimer = null;

function autoSaveShowFreeformNoteDebounced() {
    clearTimeout(freeformSaveTimer);
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    freeformSaveTimer = setTimeout(() => {
        const showId = state.selectedNotesShowId;
        if (!showId) return;
        const text = document.getElementById('notes-freeform-textarea').value.trim();
        if (text) state.showNotes[showId] = text;
        else delete state.showNotes[showId];
        saveState();
        if (state.selectedSetlistShowId === showId) {
            const setlistDiary = document.getElementById('setlist-diary-textarea');
            if (setlistDiary) setlistDiary.value = text;
        }
    }, 450);
}

function autoSaveShowCasualJottingDebounced() {
    clearTimeout(casualJottingSaveTimer);
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    casualJottingSaveTimer = setTimeout(() => {
        const showId = state.selectedNotesShowId;
        if (!showId) return;
        // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
        const text = (document.getElementById('notes-casual-jotting-textarea')?.value || '').trim();
        if (text) state.showCasualNotes[showId] = text;
        else delete state.showCasualNotes[showId];
        saveState();
        if (state.selectedSetlistShowId === showId) {
            const setlistCasual = document.getElementById('setlist-casual-textarea');
            if (setlistCasual) setlistCasual.value = text;
        }
    }, 450);
}

function autoSaveSetlistCasualDebounced() {
    clearTimeout(setlistCasualDebounceTimer);
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    setlistCasualDebounceTimer = setTimeout(async () => {
        const showId = state.selectedSetlistShowId;
        if (!showId) return;
        // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
        const text = (document.getElementById('setlist-casual-textarea')?.value || '').trim();
        if (text) state.showCasualNotes[showId] = text;
        else delete state.showCasualNotes[showId];
        await saveState();
        if (state.selectedNotesShowId === showId) {
            const notesCasual = document.getElementById('notes-casual-jotting-textarea');
            if (notesCasual) notesCasual.value = text;
        }
    }, 450);
}

async function saveShowFreeformNote() {
    const showId = state.selectedNotesShowId;
    if (!showId) return;
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    const summaryText = (document.getElementById('notes-freeform-textarea')?.value || '').trim();
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    const casualText = (document.getElementById('notes-casual-jotting-textarea')?.value || '').trim();
    if (summaryText) state.showNotes[showId] = summaryText;
    else delete state.showNotes[showId];
    if (casualText) state.showCasualNotes[showId] = casualText;
    else delete state.showCasualNotes[showId];

    if (state.selectedSetlistShowId === showId) {
        const dTa = document.getElementById('setlist-diary-textarea');
        const cTa = document.getElementById('setlist-casual-textarea');
        if (dTa) dTa.value = summaryText;
        if (cTa) cTa.value = casualText;
    }

    await saveState();
    showToast('亮点总结与随笔已分别保存并同步！', 'success');
}

// =====================================================================
// 视图 3：场次歌单（顶部 Summary 亮点日记 + 弹窗录点歌/限定 + 3分组置顶严格一歌一行）
// =====================================================================
function autoSaveSetlistDiaryDebounced() {
    const hint = document.getElementById('setlist-diary-saved-hint');
    if (hint) hint.textContent = '保存中...';
    clearTimeout(setlistDiaryDebounceTimer);
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    setlistDiaryDebounceTimer = setTimeout(async () => {
        const showId = state.selectedSetlistShowId;
        if (!showId) return;
        const text = (document.getElementById('setlist-diary-textarea').value || '').trim();
        if (text) state.showNotes[showId] = text;
        else delete state.showNotes[showId];
        await saveState();
        if (hint) hint.textContent = '已保存 · 同步当日记录';
        if (state.selectedNotesShowId === showId) {
            const notesTa = document.getElementById('notes-freeform-textarea');
            if (notesTa) notesTa.value = text;
        }
    }, 500);
}

function openSmartEntryModal(category = 'request') {
    setSmartEntryCategory(category);
    document.getElementById('setlist-quick-request-input').value = '';
    renderRecentTopRequestsBar();
    document.getElementById('smart-entry-modal').classList.remove('hidden');
    lucide.createIcons();
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    setTimeout(() => document.getElementById('setlist-quick-request-input').focus(), 50);
}

function closeSmartEntryModal() {
    document.getElementById('smart-entry-modal').classList.add('hidden');
}

function setSmartEntryCategory(cat) {
    state.smartEntryCategory = cat;
    const reqBtn = document.getElementById('entry-cat-request-btn');
    const spcBtn = document.getElementById('entry-cat-special-btn');
    const hintEl = document.getElementById('smart-entry-hint-text');
    const priWrap = document.getElementById('quick-req-priority-wrap');
    const priCheck = document.getElementById('quick-req-priority-check');

    // 星标只跟限定走：限定恒星标 → 藏起勾选框；点歌默认不带星 → 显示且不勾
    if (priWrap) priWrap.classList.toggle('hidden', cat === 'special');
    if (priCheck) priCheck.checked = cat === 'special';

    if (cat === 'special') {
        spcBtn.className = 'py-1.5 px-2.5 rounded-lg text-[13px] font-extrabold bg-forest text-white shadow-2xs transition';
        reqBtn.className = 'py-1.5 px-2.5 rounded-lg text-[13px] font-bold text-sage-muted hover:text-sage-ink transition';
        hintEl.innerHTML = '录入<strong>单场限定曲目</strong>（将置于列表最顶端第一组，自动带星标），空格 / 顿号 / 逗号 / 书名号《》都是分首，括号内容自动提取为亮点备注。';
    } else {
        reqBtn.className = 'py-1.5 px-2.5 rounded-lg text-[13px] font-extrabold bg-coral text-white shadow-2xs transition';
        spcBtn.className = 'py-1.5 px-2.5 rounded-lg text-[13px] font-bold text-sage-muted hover:text-sage-ink transition';
        hintEl.innerHTML = '空格 / 顿号 / 逗号 / 书名号《》都是分首，例：<code class="bg-sage-tint px-1 rounded text-sage-ink">崇拜 霸王别姬（+演员）、《我害怕》 A女鞋 顽疾</code>（括号是附加项进备注，第3首起默认网选）';
    }
}

function renderRecentTopRequestsBar() {
    const bar = document.getElementById('recent-top-requests-bar');
    if (!bar) return;
    const freq = {};
    Object.values(state.showRequests || {}).forEach(list => {
        if (!Array.isArray(list)) return;
        list.forEach(item => {
            if (item.song) freq[item.song] = (freq[item.song] || 0) + 1;
        });
    });
    const sorted = Object.entries(freq).sort((a, b) => b[1] - a[1]).map(e => e[0]);
    const poolExtras = [
        '女鞋', '绅士', '意外', '方圆几里', '迟迟', '洛城', '野心', '渡',
        '其实', '认真的雪', '演员', '丑八怪', '动物世界', '怪咖', '粉钻',
        '违背的青春', '骆驼', '媚人', '天外来物', '深深爱过你', '跃'
    ];
    poolExtras.forEach(name => {
        if (!sorted.includes(name)) sorted.push(name);
    });

    bar.innerHTML = sorted.slice(0, 18).map(name => `
        <button type="button" onclick="appendTokenToSmartEntryInput('${escapeJs(name)}')" class="shrink-0 px-2.5 py-1 rounded-full bg-sage-tint hover:bg-coral hover:text-white text-sage-ink border border-sage-border text-[13px] font-bold transition cursor-pointer">
            + ${escapeHtml(name)}
        </button>
    `).join('');
}

function appendTokenToSmartEntryInput(songName) {
    const input = document.getElementById('setlist-quick-request-input');
    if (!input) return;
    const cur = input.value.trim();
    input.value = cur ? `${cur} ${songName}` : songName;
    input.focus();
}

async function submitSmartEntryFromModal() {
    const showId = state.selectedSetlistShowId;
    if (!showId) return;
    const input = document.getElementById('setlist-quick-request-input');
    const raw = (input.value || '').trim();
    if (!raw) {
        showToast('请输入曲目名称', 'warning');
        return;
    }

    const defaultPriority = document.getElementById('quick-req-priority-check').checked;
    const isSpecialMode = state.smartEntryCategory === 'special';

    if (isSpecialMode) {
        if (!Array.isArray(state.showSpecials[showId])) state.showSpecials[showId] = [];
        const parsedItems = parseSmartRequestInput(raw, 0);
        if (parsedItems.length === 0) {
            showToast('未识别到有效歌名', 'warning');
            return;
        }
        parsedItems.forEach(item => {
            if (!state.showSpecials[showId].includes(item.song)) {
                state.showSpecials[showId].push(item.song);
            }
            // 单场限定：恒星标（最优先），不再依赖勾选框
            const prevMeta = getComboMeta(showId, item.song);
            updateComboMeta(showId, item.song, {
                highlight: item.extractedNote || prevMeta.highlight,
                isPriority: true
            });
        });
        closeSmartEntryModal();
        await saveState();
        renderSetlistView();
        renderFocusBannerAndInventory();
        updateDrawMetrics();
        showToast(`已置顶加入 ${parsedItems.length} 首「单场限定」`, 'success');
    } else {
        if (!Array.isArray(state.showRequests[showId])) state.showRequests[showId] = [];
        const existingCount = state.showRequests[showId].length;
        const parsedItems = parseSmartRequestInput(raw, existingCount);
        if (parsedItems.length === 0) {
            showToast('未识别到有效歌名', 'warning');
            return;
        }
        parsedItems.forEach(item => {
            const sameIdx = state.showRequests[showId].findIndex(r => r.song === item.song);
            if (sameIdx !== -1) {
                state.showRequests[showId][sameIdx] = {
                    song: item.song,
                    order: item.order,
                    zone: item.zone,
                    isOnline: item.isOnline
                };
            } else {
                state.showRequests[showId].push({
                    song: item.song,
                    order: item.order,
                    zone: item.zone,
                    isOnline: item.isOnline
                });
            }

            // 点歌：星标只认手动勾选，括号备注只写亮点，不再顺手带星
            if (item.extractedNote || defaultPriority) {
                const prevMeta = getComboMeta(showId, item.song);
                updateComboMeta(showId, item.song, {
                    highlight: item.extractedNote || prevMeta.highlight,
                    isPriority: Boolean(defaultPriority) || prevMeta.isPriority
                });
            }
        });
        closeSmartEntryModal();
        await saveState();
        renderSetlistView();
        renderFocusBannerAndInventory();
        updateDrawMetrics();
        showToast(`已录入 ${parsedItems.length} 首点歌（置顶至第二组）`, 'success');
    }
}

async function cycleSetlistRequestZone(songName) {
    const showId = state.selectedSetlistShowId;
    const info = getShowRequestInfo(showId, songName);
    if (!info) return;
    const zones = ['', 'A', 'B', 'C', 'D'];
    info.zone = zones[(zones.indexOf(info.zone || '') + 1) % zones.length];
    await saveState();
    renderSetlistView();
}

async function toggleSetlistRequestOnline(songName) {
    const showId = state.selectedSetlistShowId;
    const info = getShowRequestInfo(showId, songName);
    if (!info) return;
    info.isOnline = !info.isOnline;
    await saveState();
    renderSetlistView();
}

// =====================================================================
// 点歌「方位 / 网选·现场」设置面板：行内不再常驻「位」「现」两个占位按钮，
// 改成点「点N」角标弹出，需要时才改（没填就留空）
// =====================================================================
let requestMetaMenuEl = null;
let requestMetaMenuCtx = null;
let requestMetaMenuBound = false;

function ensureRequestMetaMenuEl() {
    if (requestMetaMenuEl) return requestMetaMenuEl;
    const el = document.createElement('div');
    el.id = 'request-meta-menu';
    el.className = 'request-meta-menu hidden';
    document.body.appendChild(el);
    requestMetaMenuEl = el;

    if (!requestMetaMenuBound) {
        requestMetaMenuBound = true;
        document.addEventListener('pointerdown', e => {
            if (!requestMetaMenuCtx) return;
            if (e.target.closest && e.target.closest('#request-meta-menu')) return;
            if (e.target.closest && e.target.closest('[data-req-meta-btn]')) return;
            closeRequestMetaMenu();
        }, true);
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape') closeRequestMetaMenu();
        });
        window.addEventListener('scroll', () => closeRequestMetaMenu(), true);
    }
    return el;
}

function openRequestMetaMenu(song, btn) {
    const showId = state.selectedSetlistShowId;
    const info = getShowRequestInfo(showId, song);
    if (!showId || !info || !btn) return;

    if (requestMetaMenuCtx && requestMetaMenuCtx.btn === btn) {
        closeRequestMetaMenu();
        return;
    }

    const el = ensureRequestMetaMenuEl();
    const zoneKeys = ['', 'A', 'B', 'C', 'D'];
    const zoneHtml = zoneKeys.map(z => `
        <button type="button" data-rmm-zone="${z}" title="${z ? `${z} 区方位` : '不填方位'}" class="request-meta-opt ${((info.zone || '') === z) ? 'on' : ''}">${z || '空'}</button>
    `).join('');
    el.innerHTML = `
        <div class="request-meta-row">
            <span class="request-meta-label">方位</span>
            ${zoneHtml}
        </div>
        <div class="request-meta-row">
            <span class="request-meta-label">方式</span>
            <button type="button" data-rmm-online="1" title="网选" class="request-meta-opt wide ${info.isOnline ? 'on' : ''}">网选</button>
            <button type="button" data-rmm-online="0" title="现场点歌" class="request-meta-opt wide ${info.isOnline ? '' : 'on'}">现场</button>
        </div>
    `;
    el.classList.remove('hidden');
    positionSetlistStatusMenu(el, btn);

    requestMetaMenuCtx = { song, btn };
    el.querySelectorAll('[data-rmm-zone]').forEach(b => {
        b.onclick = async ev => {
            ev.stopPropagation();
            const z = b.dataset.rmmZone || '';
            closeRequestMetaMenu();
            await setSetlistRequestZone(song, z);
        };
    });
    el.querySelectorAll('[data-rmm-online]').forEach(b => {
        b.onclick = async ev => {
            ev.stopPropagation();
            const on = b.dataset.rmmOnline === '1';
            closeRequestMetaMenu();
            await setSetlistRequestOnline(song, on);
        };
    });
}

function closeRequestMetaMenu() {
    requestMetaMenuCtx = null;
    if (requestMetaMenuEl) requestMetaMenuEl.classList.add('hidden');
}

async function setSetlistRequestZone(songName, zone) {
    const showId = state.selectedSetlistShowId;
    const info = getShowRequestInfo(showId, songName);
    if (!info) return;
    info.zone = zone || '';
    await saveState();
    renderSetlistView();
}

async function setSetlistRequestOnline(songName, isOnline) {
    const showId = state.selectedSetlistShowId;
    const info = getShowRequestInfo(showId, songName);
    if (!info) return;
    info.isOnline = Boolean(isOnline);
    await saveState();
    renderSetlistView();
}

// 备注编辑：居中卡片（替代原生 prompt，手机上不会顶到页面最上方）
let setlistNoteCtx = null;   // { song }

function editSetlistInlineNote(songName) {
    openSetlistNoteModal(songName);
}

function openSetlistNoteModal(songName) {
    const showId = state.selectedSetlistShowId;
    if (!showId) return;
    const meta = getComboMeta(showId, songName);

    setlistNoteCtx = { song: songName };

    const titleEl = document.getElementById('setlist-note-title');
    if (titleEl) titleEl.textContent = `《${songName}》备注`;

    const ta = document.getElementById('setlist-note-input');
    if (ta) ta.value = meta.highlight || '';
    autoGrowSetlistNoteInput();

    const modal = document.getElementById('setlist-note-modal');
    if (modal) modal.classList.remove('hidden');

    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (typeof lucide !== 'undefined') lucide.createIcons();
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    setTimeout(() => { if (ta && !modal.classList.contains('hidden')) ta.focus(); }, 50);
}

function closeSetlistNoteModal() {
    const modal = document.getElementById('setlist-note-modal');
    if (modal) modal.classList.add('hidden');
    setlistNoteCtx = null;
}

// 输入时自动撑高，上限 220px（超出内部滚动）
function autoGrowSetlistNoteInput() {
    const ta = document.getElementById('setlist-note-input');
    if (!ta) return;
    ta.style.height = 'auto';
    const h = Math.min(ta.scrollHeight || 0, 220);
    ta.style.height = `${h}px`;
}

function clearSetlistNoteInput() {
    const ta = document.getElementById('setlist-note-input');
    if (!ta) return;
    ta.value = '';
    autoGrowSetlistNoteInput();
    ta.focus();
}

async function saveSetlistNote() {
    const ctx = setlistNoteCtx;
    const showId = state.selectedSetlistShowId;
    if (!ctx || !showId) { closeSetlistNoteModal(); return; }

    const ta = document.getElementById('setlist-note-input');
    const trimmed = ((ta && ta.value) || '').trim();

    // 写亮点不再顺手点星标：星标只由限定录入 / 手动星标按钮决定
    updateComboMeta(showId, ctx.song, { highlight: trimmed });
    syncTaskHighlightSnapshots(showId, ctx.song, trimmed);

    const songName = ctx.song;
    await saveState();
    closeSetlistNoteModal();
    renderSetlistView();
    updateDrawMetrics();
    showToast(trimmed ? `已保存《${songName}》的备注` : `已清除《${songName}》的备注`, 'success');
}

// 状态四档：未发布 / 已发片段 / 已发整曲 / 素材不足
const SETLIST_STATUS_OPTIONS = [
    { key: 'pending', label: '未', title: '未发布', cls: 'active-pending' },
    { key: 'clip', label: '片', title: '已发片段', cls: 'active-clip' },
    { key: 'full', label: '整', title: '已发整曲', cls: 'active-full' },
    { key: 'insufficient', label: '缺', title: '素材不足', cls: 'active-insufficient' }
];

// 已完成态在行内直接显示成勾，比「整」字更像待办清单的划掉
const SETLIST_STATUS_DONE_SVG = '<svg viewBox="0 0 14 14" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.6 7.4L5.7 10.4L11.4 4"/></svg>';

// 排期任务卡的发布状态四档：色值和歌单状态键完全一致
// （未深绿 / 片蓝 / 整绿 / 缺玫红），点击循环推进，不弹浮层
const SCHED_STATUS_OPTS = [
    { key: 'pending', label: '未', title: '待发布', cls: 'is-pending' },
    { key: 'insufficient', label: '缺', title: '素材不足', cls: 'is-insufficient' },
    { key: 'clip', label: '片', title: '已发片段', cls: 'is-clip' },
    { key: 'full', label: '整', title: '已发整曲', cls: 'is-full' }
];

// 排期卡行内空间小，片/整 单独一个字太含糊；只有排期卡用两字版，
// 歌单页状态浮层（setlist-status-menu-item）仍用上面的单字，避免菜单变宽
const SCHED_KEY_LABEL = { pending: '未', insufficient: '缺', clip: '片段', full: '整曲' };

// 打钩那一下要给这一行放动画：渲染前记下歌名，渲染后立刻清掉
let setlistDoneAnimSong = null;

// 状态浮层：惰性创建，全局只一个；点外部 / Esc / 滚动即收起
let setlistStatusMenuEl = null;
let setlistStatusMenuCtx = null;   // { song, btn }
let setlistStatusMenuBound = false;

function ensureSetlistStatusMenuEl() {
    if (setlistStatusMenuEl) return setlistStatusMenuEl;
    const el = document.createElement('div');
    el.id = 'setlist-status-menu';
    el.className = 'setlist-status-menu hidden';
    document.body.appendChild(el);
    setlistStatusMenuEl = el;

    if (!setlistStatusMenuBound) {
        setlistStatusMenuBound = true;
        document.addEventListener('pointerdown', e => {
            if (!setlistStatusMenuCtx) return;
            if (e.target.closest && e.target.closest('#setlist-status-menu')) return;
            if (e.target.closest && e.target.closest('[data-setlist-status-btn]')) return;
            if (e.target.closest && e.target.closest('[data-bulk-status-btn]')) return;
            closeSetlistStatusMenu();
        }, true);
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape') closeSetlistStatusMenu();
        });
        window.addEventListener('scroll', () => closeSetlistStatusMenu(), true);
    }
    return el;
}

// 浮层定位：贴在锚点按钮下方，右边越界左移，下方不够翻到上方
function positionSetlistStatusMenu(el, anchorEl) {
    const r = anchorEl.getBoundingClientRect();
    const w = el.offsetWidth || 180;
    const h = el.offsetHeight || 46;
    let left = r.right - w;
    if (left < 8) left = 8;
    if (left + w > window.innerWidth - 8) left = Math.max(8, window.innerWidth - w - 8);
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
}

function openSetlistStatusMenu(song, btn) {
    const showId = state.selectedSetlistShowId;
    if (!btn || !showId) return;

    // 再点同一个按钮 = 收起
    if (setlistStatusMenuCtx && setlistStatusMenuCtx.btn === btn) {
        closeSetlistStatusMenu();
        return;
    }

    const el = ensureSetlistStatusMenuEl();
    const meta = getComboMeta(showId, song);
    el.innerHTML = buildSetlistStatusMenuHtml({ statusKey: meta.status });
    el.classList.remove('hidden');
    positionSetlistStatusMenu(el, btn);

    setlistStatusMenuCtx = { song, btn };
    el.querySelectorAll('[data-setlist-status-opt]').forEach(item => {
        item.onclick = async ev => {
            ev.stopPropagation();
            const key = item.dataset.setlistStatusOpt;
            closeSetlistStatusMenu();
            if (key !== meta.status) await changeSetlistSongStatus(song, key);
        };
    });
}

// 浮层内容：只放四档发布状态；优先发改由行内星标负责，不再进浮层
function buildSetlistStatusMenuHtml({ statusKey }) {
    return SETLIST_STATUS_OPTIONS.map(o => `
        <button type="button" data-setlist-status-opt="${o.key}" title="${o.title}" class="setlist-status-menu-item ${statusKey === o.key ? o.cls : ''}">${o.label}</button>
    `).join('');
}

// 单曲优先发开关：只翻 isPriority，不碰 status
async function toggleSetlistSongPriority(song) {
    const showId = state.selectedSetlistShowId;
    if (!showId) return;
    const next = !getComboMeta(showId, song).isPriority;
    updateComboMeta(showId, song, { isPriority: next });

    await saveState();
    renderSetlistView();
    updateDrawMetrics();
    showToast(next ? `已把《${song}》标为优先发` : `已取消《${song}》的优先标记`, 'success');
}

// 多选批量改状态：复用同一个浮层容器，ctx 打 bulk 标记
function openSetlistBulkStatusMenu(btn) {
    const songs = setlistSelectState.songs;
    if (!songs.length) {
        showToast('先勾选要改状态的曲目', 'info');
        return;
    }
    if (setlistStatusMenuCtx && setlistStatusMenuCtx.bulkBtn === btn) {
        closeSetlistStatusMenu();
        return;
    }

    const el = ensureSetlistStatusMenuEl();
    // 优先发已从浮层拆到操作条上的独立按钮，这里只渲染四档状态
    el.innerHTML = buildSetlistStatusMenuHtml({ statusKey: null });
    el.classList.remove('hidden');
    positionSetlistStatusMenu(el, btn);

    setlistStatusMenuCtx = { bulk: true, bulkBtn: btn, song: '' };
    el.querySelectorAll('[data-setlist-status-opt]').forEach(item => {
        item.onclick = async ev => {
            ev.stopPropagation();
            const key = item.dataset.setlistStatusOpt;
            closeSetlistStatusMenu();
            await bulkChangeSetlistStatus(key);
        };
    });
}

// 批量设置优先发：全优先则全部取消，否则全部置为优先
async function bulkSetSetlistPriority() {
    const showId = state.selectedSetlistShowId;
    const songs = [...setlistSelectState.songs];
    if (!showId || songs.length === 0) return;

    const next = !songs.every(s => getComboMeta(showId, s).isPriority);
    songs.forEach(song => updateComboMeta(showId, song, { isPriority: next }));

    await saveState();
    exitSetlistSelectMode(true);
    renderSetlistView();
    renderFocusBannerAndInventory();
    updateDrawMetrics();
    showToast(next ? `已将 ${songs.length} 首标为优先发` : `已取消 ${songs.length} 首的优先标记`, 'success');
}

// 批量写入状态：一次保存一次重渲，与批量移除 / 批量排期行为保持一致（做完退出多选）
async function bulkChangeSetlistStatus(statusKey) {
    const showId = state.selectedSetlistShowId;
    const songs = [...setlistSelectState.songs];
    if (!showId || songs.length === 0) return;

    songs.forEach(song => updateComboMeta(showId, song, { status: statusKey, snoozeUntil: null }));

    await saveState();
    exitSetlistSelectMode(true);
    renderSetlistView();
    renderFocusBannerAndInventory();
    updateDrawMetrics();

    const label = (SETLIST_STATUS_OPTIONS.find(o => o.key === statusKey) || {}).title || statusKey;
    showToast(`已将 ${songs.length} 首标为「${label}」`, 'success');
}

function closeSetlistStatusMenu() {
    setlistStatusMenuCtx = null;
    if (setlistStatusMenuEl) setlistStatusMenuEl.classList.add('hidden');
}

// =====================================================================
// 状态键：单击 = 待办式打钩（一步完成），长按 0.4s = 原来的四档浮层
// 按住按钮时先掐断冒泡，行级 600ms 长按多选抢不走这次操作
// =====================================================================
const SETLIST_STATUS_TAP_MS = 400;

let setlistStatusTapTimer = null;
let setlistStatusTapSong = '';
let setlistStatusTapStart = null;
let setlistStatusTapFired = false;
let setlistStatusTapBound = false;

// 一键完成 / 撤销：做完立刻划线变淡，不再需要「点开→选整」两步
async function quickToggleSetlistDone(song) {
    const showId = state.selectedSetlistShowId;
    if (!showId || !song) return;

    const cur = getComboMeta(showId, song).status;
    const next = cur === 'full' ? 'pending' : 'full';

    closeSetlistStatusMenu();
    // 打钩才放动画；撤销是安静的，不顺带闪一下
    setlistDoneAnimSong = next === 'full' ? song : null;
    updateComboMeta(showId, song, { status: next, snoozeUntil: null });

    await saveState();
    renderSetlistView();
    setlistDoneAnimSong = null;
    renderFocusBannerAndInventory();
    updateDrawMetrics();
}

function bindSetlistStatusTap() {
    const listEl = document.getElementById('setlist-songs-list');
    if (!listEl || setlistStatusTapBound) return;
    setlistStatusTapBound = true;

    const statusBtnOf = target => (target && target.closest) ? target.closest('[data-setlist-status-btn]') : null;
    const songOfBtn = btn => {
        const row = btn && btn.closest ? btn.closest('[data-setlist-song]') : null;
        return row ? (row.dataset.setlistSong || '') : '';
    };
    const clearTap = () => {
        if (setlistStatusTapTimer) { clearTimeout(setlistStatusTapTimer); setlistStatusTapTimer = null; }
        setlistStatusTapSong = '';
        setlistStatusTapStart = null;
        setlistStatusTapFired = false;
    };

    listEl.addEventListener('pointerdown', e => {
        const btn = statusBtnOf(e.target);
        if (!btn) return;
        e.stopPropagation();
        if (setlistSelectState.active) return;
        const song = songOfBtn(btn);
        if (!song) return;
        if (setlistStatusMenuCtx && setlistStatusMenuCtx.btn !== btn) closeSetlistStatusMenu();
        clearTap();
        setlistStatusTapSong = song;
        setlistStatusTapStart = { x: e.clientX, y: e.clientY };
        // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
        setlistStatusTapTimer = setTimeout(() => {
            setlistStatusTapTimer = null;
            setlistStatusTapFired = true;
            // 这 0.4 秒里列表若被重渲过，手里的按钮已脱离 DOM，rect 会全变 0、
            // 浮层直接飞屏幕左上角；这里按歌名重新取一次锚点
            let anchor = btn;
            if (!anchor.isConnected) {
                const rows = listEl.querySelectorAll('[data-setlist-song]');
                for (let i = 0; i < rows.length; i++) {
                    if (rows[i].dataset.setlistSong !== song) continue;
                    const fresh = rows[i].querySelector('[data-setlist-status-btn]');
                    if (fresh) anchor = fresh;
                    break;
                }
            }
            openSetlistStatusMenu(song, anchor);
        }, SETLIST_STATUS_TAP_MS);
    }, true);

    // 按下后横向滑走（想滚列表 / 点到别的行）就当没点过，别弹浮层
    listEl.addEventListener('pointermove', e => {
        if (!setlistStatusTapSong || !setlistStatusTapStart) return;
        const dx = e.clientX - setlistStatusTapStart.x;
        const dy = e.clientY - setlistStatusTapStart.y;
        if (Math.sqrt(dx * dx + dy * dy) > 12) clearTap();
    }, true);

    listEl.addEventListener('pointerup', e => {
        if (!setlistStatusTapSong) return;
        e.stopPropagation();
        if (setlistStatusTapFired) { clearTap(); return; }   // 长按已经弹过浮层了
        const song = songOfBtn(statusBtnOf(e.target)) || setlistStatusTapSong;
        clearTap();
        quickToggleSetlistDone(song);
    }, true);

    // 手指抬在列表外时兜底清定时器，避免延迟 0.4s 又冒出个浮层
    document.addEventListener('pointerup', e => {
        if (!setlistStatusTapSong) return;
        if (listEl.contains(e.target)) return;
        clearTap();
    }, true);

    listEl.addEventListener('pointercancel', () => clearTap(), true);

    // 按住状态键时不出系统右键 / 长按菜单，更不能被行级长按带进多选
    listEl.addEventListener('contextmenu', e => {
        if (!statusBtnOf(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
    }, true);
}

let activeQuickCardContext = { showId: '', song: '' };

// 这首歌当前排在哪天：直接扫 schedules（songScheduleDates 只是缓存，可能脏）
// 同曲有多条时优先取「今天及以后最近的那条」，否则取过去最近的一条
function findAnyScheduledEntry(showId, song) {
    const today = getTodayStr();
    let best = null;
    Object.keys(state.schedules || {}).forEach(d => {
        const arr = state.schedules[d];
        if (!Array.isArray(arr)) return;
        const task = arr.find(t => t && t.showId === showId && t.song === song);
        if (!task) return;
        if (!best) { best = { date: d, task }; return; }
        const bestFuture = best.date >= today;
        const curFuture = d >= today;
        if (curFuture !== bestFuture) {
            if (curFuture) best = { date: d, task };
            return;
        }
        if (curFuture ? d < best.date : d > best.date) best = { date: d, task };
    });
    return best;
}

// 相对今天的说法：今天 / 明天 / 后天 / N 天后 / 已逾期 N 天
function schedRelativeLabel(dateStr) {
    if (!dateStr) return '';
    const diff = diffDaysBetweenDateStrs(getTodayStr(), dateStr);
    if (diff === 0) return '今天';
    if (diff === 1) return '明天';
    if (diff === 2) return '后天';
    if (diff > 2) return `${diff} 天后`;
    return `已逾期 ${-diff} 天`;
}

async function setSongQuickCardSchedule(target) {
    const { showId, song } = activeQuickCardContext;
    if (!showId || !song || !target) return;

    // 只有「今天/明天/后天」三个 chip 支持同日再点取消；日期框选回同一天仍只提示，不当开关
    const isChip = target === 'today' || target === 'tomorrow' || target === 'afterTomorrow';
    const todayStr = getTodayStr();
    const toDate = target === 'today'
        ? todayStr
        : (target === 'tomorrow'
            ? addDaysToDateStr(todayStr, 1)
            : (target === 'afterTomorrow' ? addDaysToDateStr(todayStr, 2) : target));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(toDate)) return;

    const hit = findAnyScheduledEntry(showId, song);
    if (hit && hit.date === toDate) {
        if (!isChip) {
            showToast(`《${song}》已经排在 ${scheduleShortDate(toDate)}`, 'info');
            openSongQuickCardModal(showId, song);
            return;
        }

        // chip 同日再点 = 取消这天排期
        // 已发布的不能删记录：统计是按排期日期数次数，删了这次发布就凭空消失
        const metaNow = getComboMeta(showId, song);
        const published = hit.task.logType === 'clip' || hit.task.logType === 'full'
            || metaNow.status === 'clip' || metaNow.status === 'full';
        if (published) {
            showToast(`《${song}》已标为已发，先在「发布状态」里撤销，才能取消排期`, 'warning');
            openSongQuickCardModal(showId, song);
            return;
        }

        const removedDate = hit.date;
        removeScheduleTaskFromDate(removedDate, hit.task.id);
        setSongScheduledDate(showId, song, '');
        await saveState();
        renderSetlistView();
        renderScheduleWorkspaceBoard();
        renderCalendarView();
        updateDrawMetrics();
        openSongQuickCardModal(showId, song);
        showToast(`《${song}》已从 ${scheduleShortDate(removedDate)} 移除排期`, 'success');
        return;
    }

    if (hit) {
        // 已排过 → 搬家（同曲跨天搬家，保留 id 与备注快照）
        const ok = await moveScheduleTaskToDate(hit.date, hit.task.id, toDate);
        if (!ok) return;   // 失败原因由 moveScheduleTaskToDate 自己 toast
        renderSetlistView();
        openSongQuickCardModal(showId, song);
        return;
    }

    // 还没排过 → 新建一条待发布排期
    const res = writeScheduleEntryToDate(showId, song, toDate, 'pending');
    if (!res || !res.added) {
        showToast(`没能排进 ${scheduleShortDate(toDate)}，目标那天可能已有这条`, 'warning');
        return;
    }
    await saveState();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    renderSetlistView();
    updateDrawMetrics();
    openSongQuickCardModal(showId, song);
    showToast(`《${song}》已排进 ${scheduleShortDate(toDate)}`, 'success');
}

async function setSongQuickCardStatus(statusKey) {
    const { showId, song } = activeQuickCardContext;
    if (!showId || !song || !statusKey) return;

    const meta = getComboMeta(showId, song);
    if (meta.status === statusKey) return;   // 点当前档不做事，避免误触把已发翻回未发

    updateComboMeta(showId, song, { status: statusKey, snoozeUntil: null });

    // 已排期那条的 logType 跟着状态走：
    // 时间轴判定是 st || logType，只改状态会让「回退成待发」在时间轴上仍算已发
    const logType = statusKey === 'full' ? 'full' : (statusKey === 'clip' ? 'clip' : 'planned');
    Object.keys(state.schedules || {}).forEach(d => {
        (state.schedules[d] || []).forEach(t => {
            if (t && t.showId === showId && t.song === song) t.logType = logType;
        });
    });

    await saveState();
    renderSetlistView();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    renderFocusBannerAndInventory();
    updateDrawMetrics();
    openSongQuickCardModal(showId, song);

    const label = (SETLIST_STATUS_OPTIONS.find(o => o.key === statusKey) || {}).title || statusKey;
    showToast(`《${song}》已标为「${label}」`, 'success');
}

function getSongRecentPublishSummary(songName) {
    const clipRecords = [];
    const fullRecords = [];
    const coveredShowIds = new Set();
    const cutoff14d = addDaysToDateStr(getTodayStr(), -13);
    let recent14dSongPub = 0;
    let recent14dAllPub = 0;

    const showShortName = sid => {
        const s = (state.shows || []).find(x => x.id === sid);
        return s ? s.title.replace(/^\d{4}-\d{2}-\d{2}\s*/, '') : '';
    };

    Object.keys(state.schedules || {}).sort((a, b) => b.localeCompare(a)).forEach(dateStr => {
        const list = state.schedules[dateStr] || [];
        list.forEach(item => {
            if (!item || !item.song) return;
            const meta = getComboMeta(item.showId, item.song);
            const lt = item.logType;
            const st = (meta.status === 'full' || meta.status === 'clip')
                ? meta.status
                : ((lt === 'full' || lt === 'clip') ? lt : meta.status);
            if (st !== 'clip' && st !== 'full') return;

            if (dateStr >= cutoff14d) {
                recent14dAllPub++;
                if (item.song === songName) recent14dSongPub++;
            }

            if (item.song !== songName) return;
            coveredShowIds.add(item.showId);
            const rec = { date: dateStr, showShort: showShortName(item.showId) };
            if (st === 'clip') clipRecords.push(rec);
            else if (st === 'full') fullRecords.push(rec);
        });
    });

    // 兜底补入仅在歌单标过已发但未走排期日历的历史场次
    (state.shows || []).forEach(sh => {
        const m = getComboMeta(sh.id, songName);
        if (m.status === 'clip' || m.status === 'full') {
            coveredShowIds.add(sh.id);
        }
    });

    const recentRatePct = recent14dAllPub > 0
        ? Math.round((recent14dSongPub / recent14dAllPub) * 100)
        : 0;

    return {
        clipCnt: clipRecords.length,
        fullCnt: fullRecords.length,
        clipRecords,
        fullRecords,
        recent14dSongPub,
        recent14dAllPub,
        recentRatePct,
        coveredShowsCount: coveredShowIds.size,
        totalShowsCount: (state.shows || []).length
    };
}

function openSongQuickCardModal(showId, song) {
    if (!showId || !song) return;
    if (setlistSelectState.active || schedSelectMode) return;

    activeQuickCardContext = { showId, song };
    const shObj = (state.shows || []).find(s => s.id === showId);
    const shIdx = (state.shows || []).findIndex(s => s.id === showId);
    const meta = getComboMeta(showId, song);
    const pub = getSongRecentPublishSummary(song);

    const titleEl = document.getElementById('sqc-song-title');
    const showEl = document.getElementById('sqc-show-title');
    const rateEl = document.getElementById('sqc-publish-rate-badge');
    const sumEl = document.getElementById('sqc-publish-summary');
    const detEl = document.getElementById('sqc-publish-detail');
    const starBtn = document.getElementById('sqc-star-btn');
    const noteInp = document.getElementById('sqc-note-input');

    if (titleEl) titleEl.textContent = `《${song}》`;
    if (showEl) {
        showEl.textContent = shObj
            ? `${showNoText(shIdx)} · ${shObj.title}`
            : '场次曲目';
    }

    if (rateEl) {
        rateEl.textContent = `近14天发布率 ${pub.recentRatePct}%`;
        rateEl.className = pub.recentRatePct >= 20
            ? 'px-1.5 py-0.5 rounded-md bg-coral-soft border border-coral/30 font-mono text-[11px] font-extrabold text-coral'
            : 'px-1.5 py-0.5 rounded-md bg-white border border-sage-border font-mono text-[11px] font-extrabold text-forest';
    }

    const totalPub = pub.clipCnt + pub.fullCnt;
    if (sumEl) {
        if (totalPub === 0) {
            sumEl.textContent = '全库未发';
            sumEl.className = 'font-mono font-bold text-sage-muted';
        } else {
            sumEl.textContent = `全库共 ${totalPub} 次`;
            sumEl.className = 'font-mono font-extrabold text-forest';
        }
    }

    if (detEl) {
        const fmtList = arr => arr.map(r => `${r.date.slice(5)}${r.showShort ? `(${escapeHtml(r.showShort)})` : ''}`).join('、');
        const clipLine = pub.clipRecords.length > 0
            ? `<div><span class="font-bold text-sky-700">✂ 片段(${pub.clipRecords.length}次)：</span><span class="font-mono">${fmtList(pub.clipRecords)}</span></div>`
            : `<div class="text-sage-muted font-mono">✂ 片段：暂无发布日期记录</div>`;
        const fullLine = pub.fullRecords.length > 0
            ? `<div><span class="font-bold text-emeraldok">✓ 完整(${pub.fullRecords.length}次)：</span><span class="font-mono">${fmtList(pub.fullRecords)}</span></div>`
            : `<div class="text-sage-muted font-mono">✓ 完整：暂无发布日期记录</div>`;
        const balanceLine = `<div class="text-[11px] text-sage-muted font-mono pt-0.5 border-t border-sage-border/60">近14天占全站 ${pub.recent14dSongPub}/${pub.recent14dAllPub} 条 · 已发覆盖 ${pub.coveredShowsCount}/${pub.totalShowsCount} 场</div>`;
        detEl.innerHTML = clipLine + fullLine + balanceLine;
    }

    if (starBtn) {
        // 星标现在是标题行里的小图标，只切 class / title，不写 textContent（会盖掉 SVG）
        const starred = Boolean(meta.isPriority);
        starBtn.classList.toggle('on', starred);
        starBtn.title = starred ? '已标星标，点此取消' : '标为星标';
        starBtn.setAttribute('aria-label', starBtn.title);
        starBtn.setAttribute('aria-pressed', starred ? 'true' : 'false');
    }

    if (noteInp) {
        noteInp.value = (meta.highlight || '').trim();
    }

    syncSongQuickCardRankKeys(meta);
    syncSongQuickCardTags(showId, song);

    // 排期日期：已排就显示 MM/DD + 相对说法，未排就写「未排期」
    const todayStr = getTodayStr();
    const tomorrowStr = addDaysToDateStr(todayStr, 1);
    const dayAfterStr = addDaysToDateStr(todayStr, 2);
    const schedHit = findAnyScheduledEntry(showId, song);
    const schedValEl = document.getElementById('sqc-sched-value');
    const schedInputEl = document.getElementById('sqc-sched-input');
    const todayChip = document.getElementById('sqc-sched-today');
    const tomorrowChip = document.getElementById('sqc-sched-tomorrow');
    const afterChip = document.getElementById('sqc-sched-after');

    if (schedValEl) {
        if (schedHit) {
            const overdue = schedHit.date < todayStr && meta.status !== 'full' && meta.status !== 'clip';
            schedValEl.textContent = `${scheduleShortDate(schedHit.date)} · ${schedRelativeLabel(schedHit.date)}`;
            schedValEl.className = overdue
                ? 'font-mono font-extrabold text-[#C84B2F]'
                : 'font-mono font-extrabold text-forest';
        } else {
            schedValEl.textContent = '未排期';
            schedValEl.className = 'font-mono font-bold text-sage-muted';
        }
    }
    if (schedInputEl) schedInputEl.value = schedHit ? schedHit.date : '';
    if (todayChip) todayChip.classList.toggle('is-current', Boolean(schedHit) && schedHit.date === todayStr);
    if (tomorrowChip) tomorrowChip.classList.toggle('is-current', Boolean(schedHit) && schedHit.date === tomorrowStr);
    if (afterChip) afterChip.classList.toggle('is-current', Boolean(schedHit) && schedHit.date === dayAfterStr);

    // 发布状态四档：只给当前档填色
    document.querySelectorAll('[data-sqc-status]').forEach(btn => {
        const key = btn.dataset.sqcStatus;
        SETLIST_STATUS_OPTIONS.forEach(o => btn.classList.remove(`is-on-${o.key}`));
        if (key === meta.status) btn.classList.add(`is-on-${key}`);
    });

    const modal = document.getElementById('song-quick-card-modal');
    if (modal) modal.classList.remove('hidden');
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (typeof lucide !== 'undefined') lucide.createIcons();
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    setTimeout(() => { if (noteInp) noteInp.focus(); }, 40);
}

function closeSongQuickCardModal() {
    const modal = document.getElementById('song-quick-card-modal');
    if (modal) modal.classList.add('hidden');
    activeQuickCardContext = { showId: '', song: '' };
}

// =====================================================================
// 场次小卡片：每场一张（发布进度 / 排期与发布 / 分类统计 / 本场日记）
// 编号走 getShowDisplayNo；点遮罩不关，与歌卡同一规矩
// =====================================================================
let activeShowCardShowId = '';

function openShowQuickCardModal(showId) {
    if (!showId) return;
    const idx = (state.shows || []).findIndex(s => s.id === showId);
    if (idx === -1) return;
    if (setlistSelectState.active || schedSelectMode) return;

    activeShowCardShowId = showId;
    const sh = state.shows[idx];

    const titleEl = document.getElementById('shc-show-title');
    const subEl = document.getElementById('shc-show-sub');
    const progEl = document.getElementById('shc-progress');
    const barEl = document.getElementById('shc-progress-bar');
    const statEl = document.getElementById('shc-status-detail');
    const schedSumEl = document.getElementById('shc-sched-sum');
    const schedDetEl = document.getElementById('shc-sched-detail');
    const catEl = document.getElementById('shc-cat-line');
    const noteInp = document.getElementById('shc-note-input');

    if (titleEl) titleEl.textContent = sh.title || '--';

    // 本场歌单统计（限定 + 点歌 + 常规）
    const { specials, requests, regular } = getGroupedSetlistForShow(showId);
    const songs = [...specials, ...requests.map(r => r.song), ...regular];
    const cnt = { full: 0, clip: 0, insufficient: 0, pending: 0 };
    let starCnt = 0;
    let noteCnt = 0;
    songs.forEach(s => {
        const m = getComboMeta(showId, s);
        if (cnt[m.status] !== undefined) cnt[m.status] += 1; else cnt.pending += 1;
        if (m.isPriority) starCnt += 1;
        if ((m.highlight || '').trim()) noteCnt += 1;
    });
    const publishedCnt = cnt.full + cnt.clip;

    if (subEl) subEl.textContent = `本场歌单 ${songs.length} 首${getShowWeight(sh) < 1 ? ' · 特殊场' : ''}`;
    if (progEl) {
        progEl.textContent = songs.length ? `${publishedCnt}/${songs.length}` : '空场';
        progEl.className = songs.length && publishedCnt > 0
            ? 'font-mono font-extrabold text-forest'
            : 'font-mono font-bold text-sage-muted';
    }
    if (barEl) barEl.style.width = songs.length ? `${Math.round((publishedCnt / songs.length) * 100)}%` : '0%';
    if (statEl) statEl.textContent = `整曲 ${cnt.full} · 片段 ${cnt.clip} · 缺失 ${cnt.insufficient} · 未发 ${cnt.pending}`;

    // 排期与发布：遍历排期表过滤本场
    let schedCnt = 0, schedClip = 0, schedFull = 0;
    Object.keys(state.schedules || {}).forEach(dateStr => {
        (state.schedules[dateStr] || []).forEach(it => {
            if (!it || it.showId !== showId) return;
            schedCnt += 1;
            const m = getComboMeta(showId, it.song || '');
            const lt = it.logType;
            const st = (m.status === 'full' || m.status === 'clip')
                ? m.status
                : ((lt === 'full' || lt === 'clip') ? lt : m.status);
            if (st === 'clip') schedClip += 1;
            else if (st === 'full') schedFull += 1;
        });
    });
    if (schedSumEl) {
        schedSumEl.textContent = `共排 ${schedCnt} 次`;
        schedSumEl.className = schedCnt > 0 ? 'font-mono font-extrabold text-forest' : 'font-mono font-bold text-sage-muted';
    }
    if (schedDetEl) schedDetEl.textContent = `片段 ${schedClip} · 完整 ${schedFull}`;

    if (catEl) catEl.textContent = `限定 ${specials.length} · 点歌 ${requests.length}（网选 ${requests.filter(r => r.isOnline).length}）· 星标 ${starCnt} · 亮点 ${noteCnt}`;
    if (noteInp) noteInp.value = state.showNotes[showId] || '';

    const modal = document.getElementById('show-quick-card-modal');
    if (modal) modal.classList.remove('hidden');
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (typeof lucide !== 'undefined') lucide.createIcons();
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    setTimeout(() => { if (noteInp) noteInp.focus(); }, 40);
}

function closeShowQuickCardModal() {
    const modal = document.getElementById('show-quick-card-modal');
    if (modal) modal.classList.add('hidden');
    activeShowCardShowId = '';
}

async function saveShowQuickCardNote() {
    const showId = activeShowCardShowId;
    if (!showId) return;
    const ta = document.getElementById('shc-note-input');
    const text = ((ta && ta.value) || '').trim();
    if (text) state.showNotes[showId] = text;
    else delete state.showNotes[showId];
    await saveState();
    closeShowQuickCardModal();
    renderSetlistView();
    renderNotesSavedHighlightsList();
    showToast(text ? '已保存本场日记' : '已清空本场日记', 'success');
}

function jumpShowQuickCardSetlist() {
    if (!activeShowCardShowId) return;
    state.selectedSetlistShowId = activeShowCardShowId;
    saveShowSelectionPref({ setlistShowId: activeShowCardShowId });
    closeShowQuickCardModal();
    switchMainTab('setlist');
}

// 小卡片标题行分类徽标：限定 / 点歌N / 网选·现场（可点切）/ 常规
// 口径统一走 getSongSetlistCategory()，从歌单页、排期板、亮点列表打开都一样
function syncSongQuickCardTags(showId, song) {
    const wrap = document.getElementById('sqc-song-tags');
    if (!wrap) return;
    const tag = (cls, text, title) =>
        `<span class="sqc-tag ${cls}"${title ? ` title="${escapeHtml(title)}"` : ''}>${text}</span>`;

    const cat = getSongSetlistCategory(showId, song);
    const bits = [];
    if (cat.type === 'special') {
        bits.push(tag('sqc-tag-special', '限定', '单场限定（最优先，自动带星标）'));
    } else if (cat.type === 'request' && cat.reqInfo) {
        bits.push(tag(
            'sqc-tag-req',
            `点歌${cat.reqInfo.order}`,
            `第 ${cat.reqInfo.order} 首点歌${cat.reqInfo.zone ? ` · ${cat.reqInfo.zone} 区` : ''}`
        ));
        const online = Boolean(cat.reqInfo.isOnline);
        bits.push(`<button type="button" onclick="toggleSongQuickCardOnline()" title="${online ? '当前是网选，点一下改成现场点歌' : '当前是现场点歌，点一下改成网选'}" aria-pressed="${online ? 'true' : 'false'}" class="sqc-tag sqc-tag-mode${online ? ' is-online' : ''}">${online ? '网选' : '现场'}</button>`);
    } else if (cat.type === 'regular') {
        bits.push(tag('sqc-tag-regular', '常规', '本场常规歌单'));
    }
    wrap.innerHTML = bits.join('');
}

// 网选 ⇄ 现场：第 3 首起默认网选，但常有意外，就地改并立刻回写本场点歌表
// 坑：必须用卡片自己的 showId，不能复用 setSetlistRequestOnline（写死 selectedSetlistShowId）
async function toggleSongQuickCardOnline() {
    const { showId, song } = activeQuickCardContext;
    if (!showId || !song) return;
    const info = getShowRequestInfo(showId, song);
    if (!info) return;
    info.isOnline = !info.isOnline;
    await saveState();
    syncSongQuickCardTags(showId, song);
    renderSetlistView();
    renderScheduleWorkspaceBoard();
    showToast(`《${song}》已改为${info.isOnline ? '网选' : '现场点歌'}`, 'success');
}

// 优先级 1-5：只决定排期板里的先后，不碰 status / isPriority 星标
function syncSongQuickCardRankKeys(meta) {
    const m = meta || (activeQuickCardContext.showId
        ? getComboMeta(activeQuickCardContext.showId, activeQuickCardContext.song)
        : null);
    const cur = m ? (Number(m.rank) || 0) : 0;
    document.querySelectorAll('[data-sqc-rank]').forEach(btn => {
        btn.classList.toggle('is-on', Number(btn.dataset.sqcRank) === cur);
    });
}

async function setSongQuickCardRank(n) {
    const { showId, song } = activeQuickCardContext;
    if (!showId || !song) return;
    const rank = Number(n) || 0;
    if (rank < 1 || rank > 5) return;

    const cur = Number(getComboMeta(showId, song).rank) || 0;
    const next = cur === rank ? 0 : rank;   // 再点同一个数字 = 取消
    updateComboMeta(showId, song, { rank: next });
    await saveState();
    renderScheduleWorkspaceBoard();
    syncSongQuickCardRankKeys();
    showToast(next ? `《${song}》优先级设为 ${next}，排期里往前提` : `《${song}》已取消优先级`, 'success');
}

async function toggleSongQuickCardStar() {
    const { showId, song } = activeQuickCardContext;
    if (!showId || !song) return;
    const prev = getComboMeta(showId, song);
    const nextStar = !prev.isPriority;
    updateComboMeta(showId, song, { isPriority: nextStar });
    await saveState();
    renderSetlistView();
    renderScheduleWorkspaceBoard();
    updateDrawMetrics();
    openSongQuickCardModal(showId, song);
    showToast(nextStar ? `已为《${song}》加上星标` : `已取消《${song}》星标`, 'success');
}

async function saveSongQuickCardNote() {
    const { showId, song } = activeQuickCardContext;
    if (!showId || !song) return;
    const noteInp = document.getElementById('sqc-note-input');
    const trimmed = ((noteInp && noteInp.value) || '').trim();

    // 同上：备注只是备注，不再自动点星标（已有星标原样保留）
    updateComboMeta(showId, song, { highlight: trimmed });
    syncTaskHighlightSnapshots(showId, song, trimmed);

    await saveState();
    closeSongQuickCardModal();
    renderSetlistView();
    renderScheduleWorkspaceBoard();
    renderNotesSavedHighlightsList();
    updateDrawMetrics();
    showToast(trimmed ? `已保存《${song}》备注` : `已清空《${song}》备注`, 'success');
}

function renderSingleSetlistRowHtml(showId, song, rowNumber, groupType, reqInfo = null, pickMode = false, showHandle = false) {
    const meta = getComboMeta(showId, song);
    const isExcluded = meta.status === 'full' || meta.status === 'insufficient';

    const curOpt = SETLIST_STATUS_OPTIONS.find(o => o.key === meta.status) || SETLIST_STATUS_OPTIONS[0];
    const isDone = meta.status === 'full';
    const statusBtnHtml = `
        <button type="button" data-setlist-status-btn data-status="${meta.status}" title="${isDone ? '点击撤销完成（长按选四档）' : '点击直接标为已发整曲（长按选四档）'}" class="setlist-status-current ${curOpt.cls}">${isDone ? SETLIST_STATUS_DONE_SVG : curOpt.label}</button>
    `;

    const starBtnHtml = `
        <button type="button" data-setlist-star="${meta.isPriority ? '1' : '0'}" title="${meta.isPriority ? '已标为优先发，点击取消' : '标为优先发（不影响发布状态）'}" class="setlist-star-btn${meta.isPriority ? ' on' : ''}" onclick="event.stopPropagation(); toggleSetlistSongPriority('${escapeJs(song)}')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.72 5.52 6.09.89-4.41 4.3 1.04 6.07L12 17.1l-5.44 2.88 1.04-6.07-4.41-4.3 6.09-.89z"/></svg>
        </button>
    `;

    let prefixBadgeHtml = '';
    let rowTintCls = 'setlist-row-regular';

    if (groupType === 'special') {
        prefixBadgeHtml = `<span class="px-1.5 py-0.5 rounded bg-[#A87C2A] text-white text-[11px] font-extrabold shrink-0">限定</span>`;
        rowTintCls = 'setlist-row-special';
    } else if (groupType === 'request' && reqInfo) {
        prefixBadgeHtml = `
            <button type="button" data-req-meta-btn="1" onclick="event.stopPropagation(); openRequestMetaMenu('${escapeJs(song)}', this)" title="设置方位 / 网选·现场" class="setlist-req-badge shrink-0 cursor-pointer">点${reqInfo.order}</button>
            ${reqInfo.zone ? `<span class="setlist-req-tag shrink-0" title="方位 ${escapeHtml(reqInfo.zone)}">${escapeHtml(reqInfo.zone)}</span>` : ''}
            ${reqInfo.isOnline ? `<span class="setlist-req-tag is-online shrink-0" title="网选">网</span>` : ''}
        `;
        rowTintCls = 'setlist-row-request';
    } else if (meta.isPriority) {
        rowTintCls = 'setlist-row-regular-priority';
    }

    if (rowTintCls === 'setlist-row-special' || rowTintCls === 'setlist-row-request' || rowTintCls === 'setlist-row-regular-priority') {
        if (isExcluded) rowTintCls += ' opacity-85';
    } else if (isExcluded) {
        rowTintCls = 'bg-sage-tint/45 border-sage-border/60 opacity-75';
    } else if (meta.status === 'clip') {
        rowTintCls = 'bg-sky-50/55 border-sky-200';
    }

    const cleanNote = (meta.highlight || '').trim();
    const hasNote = cleanNote.length > 0;

    const addPlusHtml = !hasNote
        ? `<button type="button" onclick="event.stopPropagation(); openSongQuickCardModal('${escapeJs(showId)}', '${escapeJs(song)}')" title="添加亮点或备注" class="text-[14px] font-bold text-sage-muted/75 hover:text-forest shrink-0 px-1 cursor-pointer">+</button>`
        : '';

    const noteLineHtml = hasNote
        ? `<div onclick="event.stopPropagation(); openSongQuickCardModal('${escapeJs(showId)}', '${escapeJs(song)}')" title="${escapeHtml(cleanNote)}" class="setlist-note-scheme8">${escapeHtml(cleanNote)}</div>`
        : '';

    const schDate = getSongScheduledDate(showId, song);
    const schBadgeHtml = schDate
        ? `<span class="setlist-date-badge shrink-0" title="已排期 ${escapeHtml(schDate)}">${escapeHtml(schDate)}</span>`
        : '';

    const isPicked = pickMode && setlistSelectState.songs.includes(song);
    const pickCircleHtml = pickMode
        ? `<span data-setlist-check class="setlist-pick-circle${isPicked ? ' on' : ''}">${SETLIST_CHECK_SVG}</span>`
        : '';
    const nameCls = `text-[14px] font-extrabold truncate ${isExcluded ? 'line-through text-sage-muted' : 'text-sage-ink'}`;
    const songNameHtml = pickMode
        ? `<span data-setlist-name title="${escapeHtml(song)}" class="${nameCls}">${escapeHtml(song)}</span>`
        : `<span onclick="event.stopPropagation(); openSongQuickCardModal('${escapeJs(showId)}', '${escapeJs(song)}')" title="点击弹出小卡片" class="${nameCls} cursor-pointer hover:text-forest">${escapeHtml(song)}</span>`;

    const dragHandleHtml = (showHandle && !pickMode)
        ? `<button type="button" data-hl-handle="1" title="按住上下拖动，调整「亮点」顺序" aria-label="拖动排序" class="hl-drag-handle"><svg viewBox="0 0 8 14" aria-hidden="true"><g fill="currentColor"><circle cx="2" cy="2" r="1.15"/><circle cx="6" cy="2" r="1.15"/><circle cx="2" cy="7" r="1.15"/><circle cx="6" cy="7" r="1.15"/><circle cx="2" cy="12" r="1.15"/><circle cx="6" cy="12" r="1.15"/></g></svg></button>`
        : '';

    const donePopCls = (setlistDoneAnimSong === song) ? ' setlist-done-pop' : '';

    return `
        <div data-setlist-song="${escapeHtml(song)}"${pickMode ? ' data-setlist-row="1"' : ''} class="px-2 py-1.5 rounded-xl border transition flex flex-col min-w-0 ${rowTintCls}${pickMode ? ' setlist-row-pick' : ''}${isPicked ? ' setlist-row-picked' : ''}${donePopCls}">
            <div class="flex items-center justify-between gap-1.5 flex-nowrap min-w-0">
                <div class="flex items-center gap-1.5 min-w-0 flex-1 flex-nowrap overflow-hidden">
                    ${dragHandleHtml}
                    ${pickCircleHtml}
                    <span class="w-5 h-5 px-1 rounded-md bg-white text-forest font-mono font-extrabold text-[11px] flex items-center justify-center shrink-0${meta.isPriority ? ' setlist-num-priority' : ''}"${meta.isPriority ? ' title="优先发"' : ''}>
                        ${rowNumber}
                    </span>
                    ${prefixBadgeHtml}
                    ${songNameHtml}
                    ${addPlusHtml}
                    ${meta.isSnoozed ? '<span class="px-1.5 py-0.5 rounded bg-amberwarm-soft text-amberwarm-dark text-[11px] font-bold shrink-0">2d</span>' : ''}
                </div>

                <div class="flex items-center gap-1 shrink-0 flex-nowrap">
                    ${schBadgeHtml}
                    ${starBtnHtml}
                    ${statusBtnHtml}
                </div>
            </div>
            ${noteLineHtml}
        </div>
    `;
}

function renderSetlistView() {
    const select = document.getElementById('setlist-show-select');
    if (!state.shows.length) return;

    if (!state.shows.some(s => s.id === state.selectedSetlistShowId)) {
        state.selectedSetlistShowId = state.shows[0].id;
    }

    select.innerHTML = state.shows.map((sh, idx) =>
        `<option value="${sh.id}">${showNoText(idx)} · ${escapeHtml(sh.title)}</option>`
    ).join('');
    select.value = state.selectedSetlistShowId;

    const showId = state.selectedSetlistShowId;
    const diaryTa = document.getElementById('setlist-diary-textarea');
    if (diaryTa) {
        diaryTa.value = state.showNotes[showId] || '';
    }
    const casualTa = document.getElementById('setlist-casual-textarea');
    if (casualTa) {
        casualTa.value = state.showCasualNotes[showId] || '';
    }
    syncCasualRedDots();

    const { specials, requests, regular } = getGroupedSetlistForShow(showId);
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    const hasCustom = Boolean(state.showOverrides[showId]?.customList) || specials.length > 0 || requests.length > 0;
    const resetBtn = document.getElementById('setlist-reset-override-btn');
    if (resetBtn) resetBtn.classList.toggle('hidden', !hasCustom);

    const allSongs = [...specials, ...requests.map(r => r.song), ...regular];
    const total = allSongs.length;
    let fullCnt = 0, clipCnt = 0, insuffCnt = 0, pendingCnt = 0;

    allSongs.forEach(s => {
        const st = getComboMeta(showId, s).status;
        if (st === 'full') fullCnt++;
        else if (st === 'clip') clipCnt++;
        else if (st === 'insufficient') insuffCnt++;
        else pendingCnt++;
    });

    document.getElementById('setlist-stats-text').innerHTML = `
        <span>当场共 <strong class="font-mono text-forest">${total}</strong> 首</span>
        <span class="text-emeraldok">整曲 ${fullCnt}</span>
        <span class="text-sky-600">片段 ${clipCnt}</span>
        <span class="text-rose-600">不足 ${insuffCnt}</span>
        <span class="text-coral">剩可抽 ${pendingCnt + clipCnt}</span>
    `;

    const safeTotal = total || 1;
    document.getElementById('prog-bar-full').style.width = `${(fullCnt / safeTotal) * 100}%`;
    document.getElementById('prog-bar-clip').style.width = `${(clipCnt / safeTotal) * 100}%`;
    document.getElementById('prog-bar-insuff').style.width = `${(insuffCnt / safeTotal) * 100}%`;

    renderSetlistCategoryTabs(showId, allSongs);

    const listEl = document.getElementById('setlist-songs-list');
    bindSetlistLongPress();
    bindSetlistStatusTap();
    bindHighlightDrag();
    updateSetlistSelectBar();

    // 换了场次就退出多选，避免把上一场的勾选带进这一场
    if (setlistSelectState.active && setlistSelectState.showId !== showId) {
        exitSetlistSelectMode(true);
    }

    const activeFilter = window.__setlistActiveFilterTab || '全部';
    const inlineKw = ((document.getElementById('setlist-inline-search') || {}).value || '').trim().toLowerCase();

    // 「全部」tab 才显示本场亮点总结卡片（原先置顶在曲目明细之上，现在收进 summary 里）
    const summaryBlock = document.getElementById('setlist-summary-block');
    if (summaryBlock) summaryBlock.classList.toggle('hidden', activeFilter !== '全部' || Boolean(inlineKw));

    if (total === 0) {
        listEl.innerHTML = `<div class="py-6 text-center text-[13px] text-sage-muted bg-sage-tint/60 rounded-xl">本场暂无曲目</div>`;
        return;
    }

    if (inlineKw) {
        const kwMatched = allSongs.filter(s => {
            const hl = (getComboMeta(showId, s).highlight || '').toLowerCase();
            return s.toLowerCase().includes(inlineKw) || hl.includes(inlineKw) || formatSongWithRequestTag(showId, s).toLowerCase().includes(inlineKw);
        });
        if (kwMatched.length === 0) {
            listEl.innerHTML = `<div class="py-5 text-center text-[12.5px] text-sage-muted">本场未搜到包含「${escapeHtml(inlineKw)}」的曲目</div>`;
        } else {
            const fRows = kwMatched.map((s, i) => renderSingleSetlistRowHtml(showId, s, i + 1, detectSetlistGroupForSong(showId, s), getShowRequestInfo(showId, s), setlistSelectState.active, false));
            listEl.innerHTML = `<div class="setlist-two-col-grid"><div class="setlist-col-column">${fRows.filter((_, idx) => idx % 2 === 0).join('')}</div><div class="setlist-col-column">${fRows.filter((_, idx) => idx % 2 === 1).join('')}</div></div>`;
        }
        lucide.createIcons();
        return;
    }

    // 多选态直接在原界面上做：分组、两列、序号、状态键、× 全部保留，只在行首多一个勾选圈
    const pickMode = setlistSelectState.active;

    let htmlParts = [];
    let seq = 1;

    function buildTwoColumnSetlistHtml(itemsHtmlArray) {
        const mid = Math.ceil(itemsHtmlArray.length / 2);
        const leftHtml = itemsHtmlArray.slice(0, mid);
        const rightHtml = itemsHtmlArray.slice(mid);
        return `
            <div class="setlist-two-col-grid">
                <div class="setlist-col-column">${leftHtml.join('')}</div>
                ${rightHtml.length ? '<div class="setlist-col-divider" aria-hidden="true"></div>' : ''}
                ${rightHtml.length ? `<div class="setlist-col-column">${rightHtml.join('')}</div>` : ''}
            </div>
        `;
    }

    if (activeFilter === '全部') {
        if (specials.length > 0) {
            const spRows = specials.map(song => renderSingleSetlistRowHtml(showId, song, seq++, 'special', null, pickMode));
            htmlParts.push(`
                <div class="flex items-center justify-between pt-0.5 pb-1">
                    <span class="text-[13px] font-extrabold text-[#8C6516] flex items-center gap-1">
                        <span class="w-2 h-2 rounded-full bg-[#A87C2A]"></span>
                        <span>一、单场限定（最优先 · ${specials.length} 首）</span>
                    </span>
                    <button onclick="openSmartEntryModal('special')" class="text-[11.5px] font-bold text-[#8C6516] hover:underline">+ 追加限定</button>
                </div>
                ${buildTwoColumnSetlistHtml(spRows)}
            `);
        }

        if (requests.length > 0) {
            const reqRows = requests.map(req => renderSingleSetlistRowHtml(showId, req.song, seq++, 'request', req, pickMode));
            htmlParts.push(`
                <div class="flex items-center justify-between ${specials.length > 0 ? 'pt-2.5' : 'pt-0.5'} pb-1">
                    <span class="text-[13px] font-extrabold text-[#3D6188] flex items-center gap-1">
                        <span class="w-2 h-2 rounded-full bg-[#5C82AF]"></span>
                        <span>二、现场与网选点歌（第二优先 · ${requests.length} 首）</span>
                    </span>
                    <button onclick="openSmartEntryModal('request')" class="text-[11.5px] font-bold text-[#3D6188] hover:underline">+ 继续点歌</button>
                </div>
                ${buildTwoColumnSetlistHtml(reqRows)}
            `);
        }

        // 误删的常规曲：即使整组被删光也要留一个恢复入口，否则变成死路
        const missingRegular = getMissingRegularSongs(showId);
        if (regular.length > 0 || missingRegular.length > 0) {
            const regRows = regular.map(song => renderSingleSetlistRowHtml(showId, song, seq++, 'regular', null, pickMode));
            htmlParts.push(`
                <div class="flex items-center justify-between ${(specials.length > 0 || requests.length > 0) ? 'pt-2.5' : 'pt-0.5'} pb-1">
                    <span class="text-[13px] font-extrabold text-sage-muted flex items-center gap-1">
                        <span class="w-1.5 h-1.5 rounded-full bg-sage-muted"></span>
                        <span>三、常规固定歌单（${regular.length} 首）</span>
                    </span>
                    ${missingRegular.length > 0
                        ? `<button onclick="restoreRegularSongsForShow('${escapeJs(showId)}')" title="把误删的常规曲补回来：${escapeHtml(missingRegular.join('、'))}" class="text-[11.5px] font-bold text-forest hover:underline">↩ 恢复被删的 ${missingRegular.length} 首</button>`
                        : ''}
                </div>
                ${regRows.length > 0 ? buildTwoColumnSetlistHtml(regRows) : ''}
            `);
        }
    } else {
        // 「优先发」是「未发」的子视图；「亮点」跨所有状态、按用户手动排的顺序
        let filteredSongs;
        if (activeFilter === '优先发') {
            filteredSongs = allSongs.filter(s => getSongClassification(showId, s) === '未发' && getComboMeta(showId, s).isPriority);
        } else if (activeFilter === '亮点') {
            filteredSongs = getHighlightOrderedSongs(showId, allSongs);
        } else {
            filteredSongs = allSongs.filter(s => getSongClassification(showId, s) === activeFilter);
        }
        if (filteredSongs.length === 0) {
            const emptyLabel = activeFilter === '优先发'
                ? '「优先发」下暂无曲目（点「未」左边的星标即可标记）'
                : activeFilter === '亮点'
                    ? '本场还没有写过备注的曲目（点歌名右边的「+」写一句就行）'
                    : `「${escapeHtml(activeFilter)}」分类下暂无曲目`;
            htmlParts.push(`<div class="py-5 text-center text-[12.5px] text-sage-muted">${emptyLabel}</div>`);
        } else {
            // 必须按真实分组传 groupType，否则限定 / 点歌的歌点 × 会找不到、删不掉
            const inHighlightTab = activeFilter === '亮点';
            const fRows = filteredSongs.map(s => renderSingleSetlistRowHtml(showId, s, seq++, detectSetlistGroupForSong(showId, s), null, pickMode, inHighlightTab));
            htmlParts.push(buildTwoColumnSetlistHtml(fRows));
        }
    }

    listEl.innerHTML = htmlParts.join('');
    lucide.createIcons();
}

window.__setlistActiveFilterTab = window.__setlistActiveFilterTab || '全部';

// =====================================================================
// 「亮点」tab 手动排序：每场存一个歌曲名数组，只有登记过的才有自定义位置，
// 没登记过（新写备注的歌）按歌单原顺序追加到末尾；已不存在的条目自动忽略
// =====================================================================
function getHighlightOrderedSongs(showId, allSongs) {
    const withNote = (allSongs || []).filter(s => ((getComboMeta(showId, s).highlight || '').trim()).length > 0);
    const saved = (state.highlightOrder && Array.isArray(state.highlightOrder[showId]))
        ? state.highlightOrder[showId]
        : [];
    const rank = new Map();
    saved.forEach((name, idx) => { if (!rank.has(name)) rank.set(name, idx); });

    return withNote
        .map((song, idx) => ({ song, idx, r: rank.has(song) ? rank.get(song) : Number.MAX_SAFE_INTEGER }))
        .sort((a, b) => (a.r - b.r) || (a.idx - b.idx))
        .map(x => x.song);
}

// 把 dragSong 挪到 targetSong 前面 / 后面；基准用「当前可见顺序」，顺手把脏数据洗掉
async function moveHighlightSong(showId, dragSong, targetSong, placeAfter) {
    if (!showId || !dragSong || !targetSong || dragSong === targetSong) return false;
    const order = getHighlightOrderedSongs(showId, getEffectiveSetlistForShow(showId));
    const from = order.indexOf(dragSong);
    if (from === -1) return false;
    order.splice(from, 1);
    let to = order.indexOf(targetSong);
    if (to === -1) return false;
    if (placeAfter) to += 1;
    order.splice(to, 0, dragSong);

    state.highlightOrder[showId] = order.slice();
    await saveState();
    renderSetlistView();
    showToast('「亮点」顺序已保存', 'success');
    return true;
}

// 拖拽排序：只有「亮点」tab 的 ⠿ 把手能起手，抓在捕获阶段，避免触发长按多选
let hlDragCtx = null;
let hlDragBound = false;

function bindHighlightDrag() {
    const listEl = document.getElementById('setlist-songs-list');
    if (!listEl || hlDragBound) return;
    hlDragBound = true;

    const clearMarks = () => {
        document.querySelectorAll('.hl-drop-before, .hl-drop-after').forEach(el => {
            el.classList.remove('hl-drop-before', 'hl-drop-after');
        });
    };
    const rowAt = (x, y) => {
        const el = document.elementFromPoint ? document.elementFromPoint(x, y) : null;
        return el && el.closest ? el.closest('[data-setlist-song]') : null;
    };
    const onMove = e => {
        if (!hlDragCtx) return;
        if (!hlDragCtx.moved) {
            if (Math.hypot(e.clientX - hlDragCtx.startX, e.clientY - hlDragCtx.startY) < 6) return;
            hlDragCtx.moved = true;
            if (hlDragCtx.rowEl) hlDragCtx.rowEl.classList.add('hl-dragging');
            // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
            try { if (navigator.vibrate) navigator.vibrate(8); } catch (err) {}
        }
        e.preventDefault();
        // 拖到视口上下边缘时滚一滚，长列表也能挪到底
        if (e.clientY > window.innerHeight - 70) window.scrollBy(0, 10);
        else if (e.clientY < 70) window.scrollBy(0, -10);
        clearMarks();
        const row = rowAt(e.clientX, e.clientY);
        if (row && row !== hlDragCtx.rowEl) {
            const r = row.getBoundingClientRect();
            row.classList.add(e.clientX > r.left + r.width / 2 ? 'hl-drop-after' : 'hl-drop-before');
        }
    };
    const onUp = async e => {
        const ctx = finishDrag();
        if (!ctx || !ctx.moved) return;
        const row = rowAt(e.clientX, e.clientY);
        if (!row) return;
        const targetSong = row.dataset.setlistSong || '';
        if (!targetSong || targetSong === ctx.song) return;
        const r = row.getBoundingClientRect();
        await moveHighlightSong(ctx.showId, ctx.song, targetSong, e.clientX > r.left + r.width / 2);
    };
    const onCancel = () => { finishDrag(); };
    function finishDrag() {
        clearMarks();
        const ctx = hlDragCtx;
        hlDragCtx = null;
        if (ctx && ctx.rowEl) ctx.rowEl.classList.remove('hl-dragging');
        document.removeEventListener('pointermove', onMove, true);
        document.removeEventListener('pointerup', onUp, true);
        document.removeEventListener('pointercancel', onCancel, true);
        return ctx;
    }

    listEl.addEventListener('pointerdown', e => {
        const handle = e.target && e.target.closest ? e.target.closest('[data-hl-handle]') : null;
        if (!handle) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const row = handle.closest('[data-setlist-song]');
        const showId = state.selectedSetlistShowId;
        if (!row || !showId) return;
        e.preventDefault();
        e.stopPropagation();
        hlDragCtx = {
            song: row.dataset.setlistSong || '',
            showId,
            rowEl: row,
            startX: e.clientX,
            startY: e.clientY,
            moved: false
        };
        document.addEventListener('pointermove', onMove, true);
        document.addEventListener('pointerup', onUp, true);
        document.addEventListener('pointercancel', onCancel, true);
    }, true);
}

function getSongScheduledDate(showId, songName) {
    return (state.songScheduleDates && state.songScheduleDates[showId] && state.songScheduleDates[showId][songName]) || '';
}

function setSongScheduledDate(showId, songName, dateStr) {
    if (!showId || !songName) return;
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (!state.songScheduleDates || typeof state.songScheduleDates !== 'object') {
        state.songScheduleDates = {};
    }
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (!state.songScheduleDates[showId] || typeof state.songScheduleDates[showId] !== 'object') {
        state.songScheduleDates[showId] = {};
    }
    if (dateStr) state.songScheduleDates[showId][songName] = dateStr;
    else delete state.songScheduleDates[showId][songName];
}

// 分类五档：未发（含原「待发」）/ 片段 / 整曲 / 不足 / 暂缓
// 「优先发」不是独立分类，而是「未发」里的子视图：只筛还没发且打了优先标记的曲子
// 「全部」= 本场 summary（亮点总结 + 限定/点歌/常规全景），「亮点」= 写过备注的曲目
const SETLIST_FILTER_TABS = ['全部', '亮点', '优先发', '未发', '片段', '整曲', '不足', '暂缓'];

function getSongClassification(showId, song) {
    const m = getComboMeta(showId, song);
    const st = m.status || 'pending';
    if (st === 'clip') return '片段';
    if (st === 'deferred') return '暂缓';
    if (st === 'full') return '整曲';
    if (st === 'insufficient') return '不足';
    // 待发（isPriority / isWantToPost / 已排期）不再单列，统一归入未发
    return '未发';
}

// =====================================================================
// 歌单页 · 长按多选 + 批量排期
// 状态只活在内存里（不进存档、不进云端），退出即清
// =====================================================================
const SETLIST_CHECK_SVG = '<svg viewBox="0 0 10 10" class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 5.2L4 7.2L8 3"/></svg>';

let setlistSelectState = { active: false, showId: '', songs: [] };
let setlistScheduleCursor = new Date();
let setlistLongPressBound = false;
let setlistPressTimer = null;
let setlistPressStart = null;

// 长按 / 右键进入多选：一次绑定在列表容器上，避免给每个行挂监听
function bindSetlistLongPress() {
    const listEl = document.getElementById('setlist-songs-list');
    if (!listEl || setlistLongPressBound) return;
    setlistLongPressBound = true;

    const LONG_PRESS_MS = 600;
    const MOVE_TOLERANCE = 12;

    const clearPress = () => {
        if (setlistPressTimer) { clearTimeout(setlistPressTimer); setlistPressTimer = null; }
        setlistPressStart = null;
    };
    const rowSongOf = target => {
        const row = target && target.closest ? target.closest('[data-setlist-song]') : null;
        return row ? (row.dataset.setlistSong || '') : '';
    };

    listEl.addEventListener('pointerdown', e => {
        if (setlistSelectState.active) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const song = rowSongOf(e.target);
        if (!song) return;
        clearPress();
        setlistPressStart = { x: e.clientX, y: e.clientY };
        // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
        setlistPressTimer = setTimeout(() => {
            setlistPressTimer = null;
            const showId = state.selectedSetlistShowId;
            if (!showId || !song) return;
            enterSetlistSelectMode(showId, song);
        }, LONG_PRESS_MS);
    });

    listEl.addEventListener('pointermove', e => {
        if (!setlistPressStart) return;
        const dx = e.clientX - setlistPressStart.x;
        const dy = e.clientY - setlistPressStart.y;
        if (Math.sqrt(dx * dx + dy * dy) > MOVE_TOLERANCE) clearPress();
    });

    ['pointerup', 'pointercancel', 'pointerleave'].forEach(evt => {
        listEl.addEventListener(evt, clearPress);
    });

    // 桌面右键 = 长按；移动端长按可能触发系统菜单，一并吞掉
    listEl.addEventListener('contextmenu', e => {
        const song = rowSongOf(e.target);
        if (!song) return;
        e.preventDefault();
        if (setlistSelectState.active) return;
        const showId = state.selectedSetlistShowId;
        if (showId) enterSetlistSelectMode(showId, song);
    });

    // 多选态：整行可点即勾选；状态键 / 移除 / 备注 / 改名等按钮各管自己，不参与勾选
    listEl.addEventListener('click', e => {
        if (!setlistSelectState.active) return;
        if (e.target.closest('button')) return;
        const row = e.target.closest('[data-setlist-row]');
        if (!row) return;
        const song = row.dataset.setlistSong || '';
        if (!song) return;
        toggleSetlistSelectSong(song);
    });
}

function enterSetlistSelectMode(showId, song) {
    if (!showId) return;
    setlistSelectState.active = true;
    setlistSelectState.showId = showId;
    setlistSelectState.songs = song ? [song] : [];
    closeSetlistScheduleModal();
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
        try { navigator.vibrate(15); } catch (e) { /* 震动失败不影响流程 */ }
    }
    renderSetlistView();
}

function exitSetlistSelectMode(skipRender) {
    if (!setlistSelectState.active) return;
    setlistSelectState.active = false;
    setlistSelectState.showId = '';
    setlistSelectState.songs = [];
    closeSetlistScheduleModal();
    updateSetlistSelectBar();
    if (!skipRender) renderSetlistView();
}

function toggleSetlistSelectSong(song) {
    if (!setlistSelectState.active) return;
    const idx = setlistSelectState.songs.indexOf(song);
    if (idx === -1) setlistSelectState.songs.push(song);
    else setlistSelectState.songs.splice(idx, 1);
    syncSetlistSelectRows();
    updateSetlistSelectBar();
}

function toggleSetlistSelectAll() {
    const listEl = document.getElementById('setlist-songs-list');
    if (!listEl) return;
    const songs = Array.from(listEl.querySelectorAll('[data-setlist-row]')).map(r => r.dataset.setlistSong).filter(Boolean);
    if (songs.length === 0) return;
    const allOn = songs.every(s => setlistSelectState.songs.includes(s));
    setlistSelectState.songs = allOn ? [] : songs.slice();
    syncSetlistSelectRows();
    updateSetlistSelectBar();
}

// 只切换选中态样式与勾选圈，不重写整行 className（否则会冲掉按状态算好的底色）
function syncSetlistSelectRows() {
    const listEl = document.getElementById('setlist-songs-list');
    if (!listEl) return;
    listEl.querySelectorAll('[data-setlist-row]').forEach(row => {
        const on = setlistSelectState.songs.includes(row.dataset.setlistSong || '');
        row.classList.toggle('setlist-row-picked', on);
        const box = row.querySelector('[data-setlist-check]');
        if (box) box.classList.toggle('on', on);
    });
}

function updateSetlistSelectBar() {
    const bar = document.getElementById('setlist-select-bar');
    if (!bar) return;
    bar.classList.toggle('hidden', !setlistSelectState.active);
    // 操作条浮在底部，选中态给列表补足留白，避免最后两行被盖住
    const listEl = document.getElementById('setlist-songs-list');
    if (listEl) listEl.classList.toggle('setlist-list-pb', setlistSelectState.active);
    const count = setlistSelectState.songs.length;
    const countEl = document.getElementById('setlist-select-count');
    if (countEl) countEl.textContent = `已选 ${count} 首`;
    const btn = document.getElementById('setlist-select-schedule-btn');
    if (btn) btn.disabled = count === 0;

    // 优先按钮：选中曲目全部已优先 → 显示「取消优先」并珊瑚高亮；否则显示「优先」
    const priBtn = document.getElementById('setlist-select-pri-btn');
    if (priBtn) {
        const showId = state.selectedSetlistShowId;
        const allPri = count > 0 && setlistSelectState.songs.every(s => getComboMeta(showId, s).isPriority);
        priBtn.classList.toggle('on', allPri);
        priBtn.textContent = allPri ? '取消优先' : '优先';
        priBtn.disabled = count === 0;
    }
}

function openSetlistScheduleModal() {
    const modal = document.getElementById('setlist-schedule-modal');
    if (!modal) return;
    const songs = setlistSelectState.songs;
    if (songs.length === 0) {
        showToast('先勾选要排期的曲目', 'info');
        return;
    }
    const countEl = document.getElementById('ssm-count');
    if (countEl) countEl.textContent = songs.length;
    const previewEl = document.getElementById('ssm-songs-preview');
    if (previewEl) {
        previewEl.textContent = songs.length <= 5
            ? songs.join(' · ')
            : `${songs.slice(0, 5).join(' · ')} 等 ${songs.length} 首`;
    }
    setlistScheduleCursor = new Date();
    renderSetlistScheduleCalendar();
    modal.classList.remove('hidden');
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

function closeSetlistScheduleModal() {
    const modal = document.getElementById('setlist-schedule-modal');
    if (modal) modal.classList.add('hidden');
}

function shiftSetlistScheduleMonth(delta) {
    const d = new Date(setlistScheduleCursor.getFullYear(), setlistScheduleCursor.getMonth() + Number(delta || 0), 1);
    setlistScheduleCursor = d;
    renderSetlistScheduleCalendar();
}

function renderSetlistScheduleCalendar() {
    const grid = document.getElementById('ssm-day-grid');
    const label = document.getElementById('ssm-month-label');
    if (!grid) return;

    const year = setlistScheduleCursor.getFullYear();
    const month = setlistScheduleCursor.getMonth();
    if (label) label.textContent = `${year} 年 ${month + 1} 月`;

    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const todayStr = getTodayStr();

    const cells = [];
    for (let i = 0; i < firstWeekday; i++) cells.push('<span></span>');

    for (let day = 1; day <= daysInMonth; day++) {
        const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const plannedCount = Array.isArray(state.schedules[iso]) ? state.schedules[iso].length : 0;
        const isToday = iso === todayStr;
        cells.push(`
            <button type="button" onclick="applyBulkScheduleToDate('${iso}')" class="py-1 rounded-lg flex flex-col items-center gap-0.5 transition cursor-pointer ${isToday ? 'border border-coral text-coral' : 'text-sage-ink hover:bg-forest-mist'}">
                <span class="font-mono text-[13px] font-extrabold leading-none">${day}</span>
                <span class="text-[10px] leading-none ${plannedCount ? 'text-forest font-bold' : 'text-transparent'}">${plannedCount || 0}</span>
            </button>
        `);
    }

    grid.innerHTML = cells.join('');
}

// 批量写入：排期工作台任务 + 歌单页日期标记，两处都写
async function applyBulkScheduleToDate(dateStr) {
    if (!dateStr) return;
    const showId = setlistSelectState.showId || state.selectedSetlistShowId;
    const songs = setlistSelectState.songs.slice();
    if (!showId || songs.length === 0) {
        showToast('还没有勾选曲目', 'info');
        return;
    }

    const shortStr = scheduleShortDate(dateStr);
    let added = 0;
    let existed = 0;
    let moved = 0;
    const blockedAt = [];

    songs.forEach(song => {
        const r = writeScheduleEntryToDate(showId, song, dateStr, 'pending');
        if (r.moved) moved++;
        else if (r.added) added++;
        if (r.skipped) existed++;
        if (r.blocked) blockedAt.push({ song, atDate: r.atDate });
        setSongScheduledDate(showId, song, shortStr);
    });

    closeSetlistScheduleModal();
    exitSetlistSelectMode(true);

    await saveState();
    renderSetlistView();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    updateDrawMetrics();

    const parts = [];
    if (added > 0) parts.push(`已排入 ${added} 首`);
    if (moved > 0) parts.push(`${moved} 首从过期日期挪来`);
    if (existed > 0) parts.push(`${existed} 首本来就在这天`);
    if (blockedAt.length > 0) {
        const dates = Array.from(new Set(blockedAt.map(b => b.atDate))).map(scheduleShortDate).join('、');
        parts.push(`${blockedAt.length} 首已排在 ${dates}（未过期）`);
    }

    if (parts.length === 0) return;
    const tone = blockedAt.length > 0 ? 'warning' : 'success';
    showToast(`${parts.join('，')}（${shortStr}）`, tone);
}

function renderSetlistCategoryTabs(showId, allSongs) {
    const tabsEl = document.getElementById('setlist-category-tabs');
    if (!tabsEl) return;

    // 旧版存着「优先发 / 待发 / 全部歌单」的话，改版后这些键已不存在，回落到 summary 视图
    if (!SETLIST_FILTER_TABS.includes(window.__setlistActiveFilterTab)) {
        window.__setlistActiveFilterTab = '全部';
    }

    const counts = { '全部': allSongs.length };
    SETLIST_FILTER_TABS.forEach(name => { if (name !== '全部') counts[name] = 0; });
    allSongs.forEach(s => {
        const c = getSongClassification(showId, s);
        const m = getComboMeta(showId, s);
        counts[c] = (counts[c] || 0) + 1;
        // 「优先发」只数「未发」里的优先曲，不与片段/整曲/不足重复计
        if (c === '未发' && m.isPriority) counts['优先发']++;
        // 「亮点」跨所有状态：只要写过备注就进来（和「全部」一样是横切视图）
        if ((m.highlight || '').trim()) counts['亮点']++;
    });

    // 顺序：「全部」（summary）和「亮点」放最前，其余分类按状态排
    tabsEl.innerHTML = SETLIST_FILTER_TABS.map(name => {
        const active = window.__setlistActiveFilterTab === name;
        return `<button type="button" onclick="window.__setlistActiveFilterTab='${escapeJs(name)}'; renderSetlistView();" class="px-2.5 py-1 rounded-full text-[12px] font-bold transition cursor-pointer ${active ? 'bg-forest text-white' : 'bg-sage-tint hover:bg-forest-mist text-sage-ink border border-sage-border'}">${escapeHtml(name)} <span class="text-[11px] opacity-80">${counts[name] || 0}</span></button>`;
    }).join('');
}

function toggleNotesCasualDrawer() {
    const d = document.getElementById('notes-casual-drawer');
    if (d) d.classList.toggle('hidden');
}

function toggleSetlistCasualDrawer() {
    const d = document.getElementById('setlist-casual-drawer');
    if (d) d.classList.toggle('hidden');
}

function syncCasualRedDots() {
    const showId = state.selectedNotesShowId || state.selectedSetlistShowId;
    const hasCasual = Boolean(((state.showCasualNotes && state.showCasualNotes[showId]) || '').trim());
    const d1 = document.getElementById('notes-casual-red-dot');
    const d2 = document.getElementById('setlist-casual-red-dot');
    if (d1) d1.classList.toggle('hidden', !hasCasual);
    if (d2) d2.classList.toggle('hidden', !hasCasual);
}

async function clearNotesCasualJotting() {
    const showId = state.selectedNotesShowId;
    if (!showId) return;
    delete state.showCasualNotes[showId];
    const nTa = document.getElementById('notes-casual-jotting-textarea');
    const sTa = document.getElementById('setlist-casual-textarea');
    if (nTa) nTa.value = '';
    if (sTa && state.selectedSetlistShowId === showId) sTa.value = '';
    const d = document.getElementById('notes-casual-drawer');
    if (d) d.classList.add('hidden');
    syncCasualRedDots();
    await saveState();
    showToast('已清空散场随笔，红点已隐藏', 'info');
}

async function clearSetlistCasualJotting() {
    const showId = state.selectedSetlistShowId;
    if (!showId) return;
    delete state.showCasualNotes[showId];
    const sTa = document.getElementById('setlist-casual-textarea');
    const nTa = document.getElementById('notes-casual-jotting-textarea');
    if (sTa) sTa.value = '';
    if (nTa && state.selectedNotesShowId === showId) nTa.value = '';
    const d = document.getElementById('setlist-casual-drawer');
    if (d) d.classList.add('hidden');
    syncCasualRedDots();
    await saveState();
    showToast('已清空散场随笔，红点已隐藏', 'info');
}


function handleSetlistShowChange() {
    state.selectedSetlistShowId = document.getElementById('setlist-show-select').value;
    if (state.selectedSetlistShowId) saveShowSelectionPref({ setlistShowId: state.selectedSetlistShowId });
    renderSetlistView();
}

function stepSelectedShow(delta) {
    const idx = state.shows.findIndex(s => s.id === state.selectedSetlistShowId);
    if (idx === -1) return;
    const next = Math.max(0, Math.min(state.shows.length - 1, idx + delta));
    state.selectedSetlistShowId = state.shows[next].id;
    saveShowSelectionPref({ setlistShowId: state.selectedSetlistShowId });
    renderSetlistView();
}

async function changeSetlistSongStatus(songName, newStatus) {
    const showId = state.selectedSetlistShowId;
    if (!showId) return;
    updateComboMeta(showId, songName, { status: newStatus, snoozeUntil: null });
    await saveState();
    renderSetlistView();
    renderFocusBannerAndInventory();
    updateDrawMetrics();
}

function ensureShowOverrideList(showId) {
    if (!state.showOverrides[showId] || !Array.isArray(state.showOverrides[showId].customList)) {
        state.showOverrides[showId] = { customList: getBaseRegularSetlistForShow(showId) };
    }
    return state.showOverrides[showId].customList;
}

async function removeSetlistSongByGroup(songName, groupType, silent = false) {
    const showId = state.selectedSetlistShowId;
    if (!showId) return;

    // 单条删除也要确认；批量入口传 silent=true，由调用方统一弹一次，避免弹 N 次
    if (!silent) {
        const ok = await confirmDialog({
            title: `从本场移除《${songName}》？`,
            desc: '常规曲目移除后，可在「常规固定歌单」标题旁点「恢复」找回。',
            confirmText: '移除此曲'
        });
        if (!ok) return;
    }

    if (groupType === 'special' && Array.isArray(state.showSpecials[showId])) {
        state.showSpecials[showId] = state.showSpecials[showId].filter(s => s !== songName);
    } else if (groupType === 'request' && Array.isArray(state.showRequests[showId])) {
        state.showRequests[showId] = state.showRequests[showId].filter(r => r.song !== songName);
        state.showRequests[showId].forEach((r, i) => { r.order = i + 1; });
    } else {
        const list = ensureShowOverrideList(showId);
        const pos = list.indexOf(songName);
        if (pos !== -1) list.splice(pos, 1);
    }

    if (silent) return;   // 批量移除时由调用方统一保存与重渲

    await saveState();
    renderSetlistView();
    renderFocusBannerAndInventory();
    updateDrawMetrics();
    showToast(`已从本场移除《${songName}》`, 'info');
}

// =====================================================================
// 通用确认弹窗：所有删除动作先过这里，Promise 化（true=确认，false=取消）
// =====================================================================
let confirmResolve = null;
let confirmModalBound = false;

function confirmDialog({ title = '确认删除？', desc = '', confirmText = '确认删除', danger = true } = {}) {
    const modal = document.getElementById('confirm-modal');
    if (!modal) return Promise.resolve(true);   // 兜底：没有弹窗节点就直接执行

    // 上一个还没作答就又弹：把上一次当取消，避免 Promise 永远挂着
    if (confirmResolve) {
        const prev = confirmResolve;
        confirmResolve = null;
        prev(false);
    }

    const titleEl = document.getElementById('confirm-title');
    const descEl = document.getElementById('confirm-desc');
    const okBtn = document.getElementById('confirm-ok-btn');
    const iconBox = document.getElementById('confirm-icon-box');

    if (titleEl) titleEl.textContent = title;
    if (descEl) {
        descEl.textContent = desc;
        descEl.classList.toggle('hidden', !desc);
    }
    if (okBtn) {
        okBtn.textContent = confirmText;
        okBtn.className = danger
            ? 'flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-[13px] font-extrabold hover:bg-rose-700 transition cursor-pointer'
            : 'flex-1 py-2.5 rounded-xl bg-coral text-white text-[13px] font-extrabold hover:bg-coral-hover transition cursor-pointer';
    }
    if (iconBox) {
        iconBox.className = danger
            ? 'w-8 h-8 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0'
            : 'w-8 h-8 rounded-xl bg-amberwarm-soft text-amberwarm-dark flex items-center justify-center shrink-0';
    }

    modal.classList.remove('hidden');
    if (window.lucide && lucide.createIcons) lucide.createIcons();
    bindConfirmModalOnce();

    return new Promise(res => { confirmResolve = res; });
}

function resolveConfirmDialog(ok) {
    const modal = document.getElementById('confirm-modal');
    if (modal) modal.classList.add('hidden');
    const r = confirmResolve;
    confirmResolve = null;
    if (r) r(Boolean(ok));
}

function bindConfirmModalOnce() {
    if (confirmModalBound) return;
    confirmModalBound = true;
    const modal = document.getElementById('confirm-modal');
    if (!modal) return;
    // 点遮罩 = 取消（点卡片内部不算）
    modal.addEventListener('pointerdown', e => {
        if (e.target === modal) resolveConfirmDialog(false);
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && confirmResolve) resolveConfirmDialog(false);
    });
}

// 批量删除时的歌名摘要：超过 3 首只列前 3 首
function summarizeSongNames(names, max = 3) {
    if (names.length <= max) return names.join('、');
    return `${names.slice(0, max).join('、')} 等 ${names.length} 首`;
}

// 判断某首歌当前属于哪一组（限定 / 点歌 / 常规），批量移除时用
function detectSetlistGroupForSong(showId, songName) {
    if ((state.showSpecials[showId] || []).includes(songName)) return 'special';
    if ((state.showRequests[showId] || []).some(r => r.song === songName)) return 'request';
    return 'regular';
}

// 纯基准常规歌单（忽略本场 customList）：临时摘掉 override 让规则重新推演一遍
function computeBaseRegularList(showId) {
    const had = Object.prototype.hasOwnProperty.call(state.showOverrides, showId);
    const saved = state.showOverrides[showId];
    delete state.showOverrides[showId];
    let base = [];
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    try {
        base = getBaseRegularSetlistForShow(showId);
    } finally {
        if (had) state.showOverrides[showId] = saved;
    }
    return base;
}

// 本场常规分组里「被删掉」的曲目（基准有、当前没有）；没有 override 说明没删过
function getMissingRegularSongs(showId) {
    const over = state.showOverrides[showId];
    if (!over || !Array.isArray(over.customList)) return [];
    const cur = new Set(over.customList);
    return computeBaseRegularList(showId).filter(s => !cur.has(s));
}

// 把被删的常规曲按基准顺序补回来；限定/点歌完全不动
async function restoreRegularSongsForShow(showId) {
    const targetId = showId || state.selectedSetlistShowId;
    if (!targetId) return;

    const missing = getMissingRegularSongs(targetId);
    if (missing.length === 0) {
        showToast('常规歌单没有缺失曲目', 'info');
        return;
    }

    const ok = await confirmDialog({
        title: `恢复 ${missing.length} 首常规曲目？`,
        desc: `《${summarizeSongNames(missing)}》。只补常规分组，限定和点歌不受影响。`,
        confirmText: `恢复 ${missing.length} 首`,
        danger: false
    });
    if (!ok) return;

    const list = ensureShowOverrideList(targetId);
    const base = computeBaseRegularList(targetId);
    const manualOnly = list.filter(s => !base.includes(s));   // 用户手动加过、基准里没有的
    state.showOverrides[targetId].customList = [...base, ...manualOnly];

    await saveState();
    renderSetlistView();
    renderFocusBannerAndInventory();
    updateDrawMetrics();
    showToast(`已恢复 ${missing.length} 首常规曲目`, 'success');
}

// 多选态批量移除：先确认一次，再逐条静默删，最后统一保存 + 重渲 + 一条 toast
async function bulkRemoveSetlistSongs() {
    const showId = state.selectedSetlistShowId;
    const songs = [...setlistSelectState.songs];
    if (!showId || songs.length === 0) {
        showToast('先勾选要移除的曲目', 'info');
        return;
    }

    const ok = await confirmDialog({
        title: `从本场移除 ${songs.length} 首？`,
        desc: `《${summarizeSongNames(songs)}》。移除后可在「常规固定歌单」标题旁点「恢复」找回常规曲目。`,
        confirmText: `移除 ${songs.length} 首`
    });
    if (!ok) return;

    songs.forEach(song => removeSetlistSongByGroup(song, detectSetlistGroupForSong(showId, song), true));

    await saveState();
    exitSetlistSelectMode(true);
    renderSetlistView();
    renderFocusBannerAndInventory();
    updateDrawMetrics();
    showToast(`已移除 ${songs.length} 首`, 'info');
}

async function resetCurrentShowOverride() {
    const showId = state.selectedSetlistShowId;
    if (!showId) return;
    delete state.showOverrides[showId];
    delete state.showSpecials[showId];
    delete state.showRequests[showId];
    await saveState();
    renderSetlistView();
    renderFocusBannerAndInventory();
    updateDrawMetrics();
    showToast('已恢复规则推演歌单', 'success');
}

function openRenameModal(mode, oldName, baseIndex = -1) {
    state.renameContext = { mode, index: baseIndex, oldName };
    document.getElementById('rename-modal-input').value = oldName;
    const scopeBox = document.getElementById('rename-scope-options');
    scopeBox.innerHTML = mode === 'base'
        ? `<button onclick="confirmRenameSong('global-base')" class="w-full py-2.5 rounded-full bg-forest hover:bg-forest-light text-white text-[13px] font-bold transition">保存基准歌名修改</button>`
        : `
            <button onclick="confirmRenameSong('show-only')" class="w-full py-2.5 rounded-full bg-forest hover:bg-forest-light text-white text-[13px] font-bold transition">仅修改本场歌单</button>
            <button onclick="confirmRenameSong('global-base')" class="w-full py-2 rounded-full bg-sage-tint hover:bg-[#E1E8E4] text-sage-ink text-[13px] font-bold transition">同步修改默认基准歌单</button>
        `;
    document.getElementById('rename-modal').classList.remove('hidden');
}

function closeRenameModal() {
    document.getElementById('rename-modal').classList.add('hidden');
    state.renameContext = null;
}

async function confirmRenameSong(scope) {
    if (!state.renameContext) return;
    const newName = document.getElementById('rename-modal-input').value.trim().replace(/^[《<【「]+|[》>】」]+$/g, '');
    if (!newName) { showToast('歌名不能为空', 'warning'); return; }
    const { mode, index, oldName } = state.renameContext;

    if (scope === 'show-only' && mode === 'setlist') {
        const showId = state.selectedSetlistShowId;
        if (Array.isArray(state.showSpecials[showId])) {
            const sIdx = state.showSpecials[showId].indexOf(oldName);
            if (sIdx !== -1) state.showSpecials[showId][sIdx] = newName;
        }
        const reqInfo = getShowRequestInfo(showId, oldName);
        if (reqInfo) reqInfo.song = newName;
        const list = ensureShowOverrideList(showId);
        const pos = list.indexOf(oldName);
        if (pos !== -1) list[pos] = newName;
    } else if (scope === 'global-base') {
        if (mode === 'base' && index >= 0) {
            state.baseSongs[index] = newName;
        } else {
            const baseIdx = state.baseSongs.indexOf(oldName);
            if (baseIdx !== -1) state.baseSongs[baseIdx] = newName;
            // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
            if (state.showOverrides[state.selectedSetlistShowId]?.customList) {
                const pos = state.showOverrides[state.selectedSetlistShowId].customList.indexOf(oldName);
                if (pos !== -1) state.showOverrides[state.selectedSetlistShowId].customList[pos] = newName;
            }
        }
    }

    closeRenameModal();
    await saveState();
    renderSetlistView();
    renderLibraryViews();
    showToast(`已更名为《${newName}》`, 'success');
}

// =====================================================================
// 视图 4：每日发布时间轴 & 月历直显歌名视图 (Tab: calendar)
// =====================================================================
function setCalSubMode(mode) {
    state.calSubMode = mode;
    document.querySelectorAll('.cal-submode-btn').forEach(btn => {
        const active = btn.dataset.calsub === mode;
        btn.className = active
            ? 'cal-submode-btn py-1.5 px-2.5 rounded-lg text-[13px] font-extrabold bg-forest text-white shadow-2xs flex items-center justify-center gap-1.5 transition'
            : 'cal-submode-btn py-1.5 px-2.5 rounded-lg text-[13px] font-bold text-sage-muted hover:text-sage-ink flex items-center justify-center gap-1.5 transition';
    });

    const tlEl = document.getElementById('cal-timeline-subview');
    const moEl = document.getElementById('cal-month-subview');
    const stEl = document.getElementById('cal-stats-subview');

    if (mode === 'timeline') {
        if (tlEl) tlEl.classList.remove('hidden');
        if (moEl) moEl.classList.add('hidden');
        if (stEl) stEl.classList.add('hidden');
        renderPublishTimelineView();
    } else if (mode === 'month') {
        if (tlEl) tlEl.classList.add('hidden');
        if (moEl) moEl.classList.remove('hidden');
        if (stEl) stEl.classList.add('hidden');
        renderCalendarMonthGrid();
    } else {
        if (tlEl) tlEl.classList.add('hidden');
        if (moEl) moEl.classList.add('hidden');
        if (stEl) stEl.classList.remove('hidden');
        renderPublishStatsView();
    }
    lucide.createIcons();
}

function setTimelineFilter(filter) {
    state.timelineFilter = filter;
    document.querySelectorAll('.tl-filter-btn').forEach(btn => {
        const active = btn.dataset.tlfilter === filter;
        btn.className = active
            ? 'tl-filter-btn px-2.5 py-1 rounded-full text-[13px] font-bold bg-forest text-white transition'
            : 'tl-filter-btn px-2.5 py-1 rounded-full text-[13px] font-semibold bg-sage-tint text-sage-muted hover:text-sage-ink transition';
    });
    renderPublishTimelineView();
}

function renderCalendarView() {
    if (state.calSubMode === 'timeline') renderPublishTimelineView();
    else if (state.calSubMode === 'month') renderCalendarMonthGrid();
    else renderPublishStatsView();
}

let tlSelectedRef = { dateStr: '', taskId: '' };

function selectTimelineCapsule(dateStr, taskId, showId, song) {
    tlSelectedRef = { dateStr, taskId };
    if (window.innerWidth < 900) {
        openSongQuickCardModal(showId, song);
        return;
    }
    renderPublishTimelineView();
}

function cycleTimelineCapsuleStatus(ev, dateStr, taskId) {
    if (ev) ev.stopPropagation();
    const task = (state.schedules[dateStr] || []).find(t => t.id === taskId);
    if (!task) return;
    const cur = getComboMeta(task.showId, task.song).status;
    const next = cur === 'pending' ? 'clip' : (cur === 'clip' ? 'full' : 'pending');
    setScheduleTaskComboStatus(dateStr, taskId, next);
}

function renderPublishTimelineView() {
    const container = document.getElementById('timeline-cards-container');
    const todayStr = getTodayStr();
    const allDates = Object.keys(state.schedules)
        .filter(d => Array.isArray(state.schedules[d]) && state.schedules[d].length > 0)
        .sort((a, b) => b.localeCompare(a));

    if (!allDates.includes(todayStr)) allDates.unshift(todayStr);

    let matchedDays = 0;
    let nodesHtml = '';
    let firstVisibleItem = null;
    let activeItem = null;

    allDates.forEach(dateStr => {
        const logs = state.schedules[dateStr] || [];
        const filteredLogs = logs.filter(item => {
            const st = getComboMeta(item.showId, item.song).status;
            const isPublished = st === 'full' || st === 'clip' || item.logType === 'full' || item.logType === 'clip';
            if (state.timelineFilter === 'published') return isPublished;
            if (state.timelineFilter === 'pending') return !isPublished;
            return true;
        });

        if (dateStr !== todayStr && filteredLogs.length === 0) return;
        if (filteredLogs.length > 0) matchedDays++;

        filteredLogs.forEach(it => {
            if (!firstVisibleItem) firstVisibleItem = { dateStr, task: it };
            if (tlSelectedRef.dateStr === dateStr && tlSelectedRef.taskId === it.id) {
                activeItem = { dateStr, task: it };
            }
        });

        const wk = getWeekdayLabel(dateStr);
        const isFuture = dateStr > todayStr;
        const isToday = dateStr === todayStr;
        const hasDone = filteredLogs.some(it => {
            const st = getComboMeta(it.showId, it.song).status;
            return st === 'full' || st === 'clip' || it.logType === 'full' || it.logType === 'clip';
        });

        const dotCls = isToday ? 'is-today' : (hasDone ? 'is-done' : '');
        const headBadge = isToday
            ? '<span class="px-1.5 py-0.2 rounded-full bg-coral text-white text-[10.5px] font-extrabold">今天</span>'
            : (isFuture ? '<span class="text-[11px] font-bold text-forest">未来排期</span>' : '');

        const capsulesHtml = filteredLogs.length === 0
            ? `<button type="button" onclick="openBackfillModalForDate('${todayStr}')" class="px-3 py-1 rounded-full bg-sage-tint/70 hover:bg-forest-mist border border-dashed border-sage-border text-[12px] text-sage-muted hover:text-forest transition cursor-pointer">+ 安排今日发布</button>`
            : `<div class="flex flex-wrap gap-2">${filteredLogs.map(item => {
                const meta = getComboMeta(item.showId, item.song);
                const isFull = meta.status === 'full';
                const isClip = meta.status === 'clip';
                const hl = resolveTaskHighlight(item.showId, item.song, item.highlightSnapshot);
                const shortShow = item.showTitle.replace(/^\d{4}-\d{2}-\d{2}\s*/, '');
                const isSelected = activeItem && activeItem.dateStr === dateStr && activeItem.task.id === item.id;

                const dotClass = isFull ? 'is-full' : (isClip ? 'is-clip' : '');
                const dotText = isFull ? '✓' : (isClip ? '片' : '');

                return `
                    <div onclick="selectTimelineCapsule('${dateStr}', '${item.id}', '${escapeJs(item.showId)}', '${escapeJs(item.song)}')" class="tl-capsule${isSelected ? ' is-active' : ''}">
                        <button type="button" onclick="cycleTimelineCapsuleStatus(event, '${dateStr}', '${item.id}')" title="点击切换状态（待发 → 片段 → 整曲）" class="tl-status-dot-btn ${dotClass}">${dotText}</button>
                        <span class="text-[11.5px] font-semibold text-sage-muted shrink-0">${escapeHtml(shortShow)}</span>
                        <span class="text-[13px] font-extrabold text-sage-ink truncate">${escapeHtml(item.song)}</span>${hl ? '<span class="w-1.5 h-1.5 rounded-full bg-coral shrink-0" title="有亮点备注"></span>' : ''}
                    </div>
                `;
            }).join('')}</div>`;

        nodesHtml += `
            <div class="tl-node-row">
                <div class="tl-date-col">
                    <div class="font-mono text-[13.5px] font-extrabold ${isToday ? 'text-coral' : 'text-sage-ink'} leading-tight">${dateStr.slice(5)}</div>
                    <div class="text-[11px] font-semibold text-sage-muted mt-0.5">${wk}</div>
                </div>
                <div class="tl-axis-col">
                    <span class="tl-axis-dot ${dotCls}"></span>
                    <span class="tl-axis-line"></span>
                </div>
                <div class="tl-body-col flex flex-col gap-1.5">
                    <div class="flex items-center justify-between gap-2 min-h-[20px]">
                        <div class="flex items-center gap-1.5">${headBadge}</div>
                        <button type="button" onclick="openBackfillModalForDate('${dateStr}')" title="在该日期补充或排期" class="w-5 h-5 rounded-full hover:bg-sage-tint text-sage-muted hover:text-forest inline-flex items-center justify-center transition cursor-pointer">
                            <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                        </button>
                    </div>
                    ${capsulesHtml}
                </div>
            </div>
        `;
    });

    if (!activeItem && firstVisibleItem) {
        activeItem = firstVisibleItem;
        tlSelectedRef = { dateStr: firstVisibleItem.dateStr, taskId: firstVisibleItem.task.id };
    }

    document.getElementById('timeline-summary-badge').textContent = `共 ${matchedDays} 天有记录`;

    if (!nodesHtml) {
        container.innerHTML = `<div class="tl-linear-board py-8 text-center text-[13px] text-sage-muted">暂无符合筛选条件的记录</div>`;
        return;
    }

    let detailPaneHtml = '';
    if (activeItem) {
        const { dateStr: dStr, task } = activeItem;
        const meta = getComboMeta(task.showId, task.song);
        const pub = getSongRecentPublishSummary(task.song);
        const hl = resolveTaskHighlight(task.showId, task.song, task.highlightSnapshot);
        const fmtRecs = arr => arr.map(r => `${r.date.slice(5)}${r.showShort ? `(${escapeHtml(r.showShort)})` : ''}`).join('、');

        detailPaneHtml = `
            <aside class="tl-detail-pane">
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                        <h3 class="text-[16px] font-extrabold text-sage-ink truncate">《${escapeHtml(task.song)}》</h3>
                        <p class="text-[12px] text-sage-muted mt-0.5 truncate">${escapeHtml(task.showTitle)} · ${dStr}</p>
                    </div>
                    <button type="button" onclick="openSongQuickCardModal('${escapeJs(task.showId)}', '${escapeJs(task.song)}')" class="px-2.5 py-1 rounded-full bg-sage-tint hover:bg-forest hover:text-white text-forest text-[11.5px] font-bold shrink-0 transition cursor-pointer">编辑卡片</button>
                </div>

                <div class="flex items-center gap-1.5 pt-1">
                    <button type="button" onclick="setScheduleTaskComboStatus('${dStr}', '${task.id}', 'pending')" class="flex-1 py-1.5 rounded-xl text-[12px] font-bold border transition cursor-pointer ${meta.status === 'pending' ? 'bg-coral text-white border-coral' : 'bg-sage-tint/70 text-sage-muted border-sage-border hover:text-sage-ink'}">待发</button>
                    <button type="button" onclick="setScheduleTaskComboStatus('${dStr}', '${task.id}', 'clip')" class="flex-1 py-1.5 rounded-xl text-[12px] font-bold border transition cursor-pointer ${meta.status === 'clip' ? 'bg-sky-600 text-white border-sky-600' : 'bg-sage-tint/70 text-sage-muted border-sage-border hover:text-sage-ink'}">已片段</button>
                    <button type="button" onclick="setScheduleTaskComboStatus('${dStr}', '${task.id}', 'full')" class="flex-1 py-1.5 rounded-xl text-[12px] font-bold border transition cursor-pointer ${meta.status === 'full' ? 'bg-emeraldok text-white border-emeraldok' : 'bg-sage-tint/70 text-sage-muted border-sage-border hover:text-sage-ink'}">已整曲</button>
                    <button type="button" onclick="removeScheduleTask('${dStr}', '${task.id}')" title="移除此条记录" class="px-2.5 py-1.5 rounded-xl bg-sage-tint/70 hover:bg-rose-50 text-sage-muted hover:text-coral border border-sage-border text-[12px] font-bold transition cursor-pointer">移除</button>
                </div>

                ${hl ? `<div class="px-3 py-2 rounded-xl bg-[#FAF8F2] border border-[#EDE6D6] text-[12px] text-[#5C554B]">💡 ${escapeHtml(hl)}</div>` : ''}

                <div class="rounded-xl bg-sage-tint/65 border border-sage-border/80 p-3 flex flex-col gap-1.5 text-[12px]">
                    <div class="flex items-center justify-between">
                        <span class="font-bold text-sage-muted">跨场次发布履历</span>
                        <span class="font-mono font-extrabold text-forest">近14天发布率 ${pub.recentRatePct}%</span>
                    </div>
                    <div><span class="font-bold text-sky-700">✂ 片段(${pub.clipCnt}次)：</span><span class="font-mono text-[11.5px]">${pub.clipRecords.length ? fmtRecs(pub.clipRecords) : '暂无'}</span></div>
                    <div><span class="font-bold text-emeraldok">✓ 完整(${pub.fullCnt}次)：</span><span class="font-mono text-[11.5px]">${pub.fullRecords.length ? fmtRecs(pub.fullRecords) : '暂无'}</span></div>
                    <div class="text-[11px] text-sage-muted font-mono pt-1 border-t border-sage-border/60">已发覆盖 ${pub.coveredShowsCount}/${pub.totalShowsCount} 场</div>
                </div>
            </aside>
        `;
    }

    container.innerHTML = `
        <div class="tl-split-layout">
            <div class="tl-linear-board">${nodesHtml}</div>
            ${detailPaneHtml}
        </div>
    `;
    lucide.createIcons();
}

function changeCalendarMonth(delta) {
    state.calMonth += delta;
    if (state.calMonth < 0) { state.calMonth = 11; state.calYear--; }
    else if (state.calMonth > 11) { state.calMonth = 0; state.calYear++; }
    renderCalendarMonthGrid();
}

function jumpCalendarToToday() {
    const now = new Date();
    state.calYear = now.getFullYear();
    state.calMonth = now.getMonth();
    state.selectedCalDate = getTodayStr();
    renderCalendarMonthGrid();
}

function selectCalDate(dateStr) {
    state.selectedCalDate = dateStr;
    renderCalendarMonthGrid();
}

function renderCalendarMonthGrid() {
    const y = state.calYear;
    const m = state.calMonth;
    document.getElementById('calendar-month-title').textContent = `${y}年 ${String(m + 1).padStart(2, '0')}月`;

    const grid = document.getElementById('calendar-days-grid');
    let startWeekday = new Date(y, m, 1).getDay() - 1;
    if (startWeekday < 0) startWeekday = 6;
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const todayStr = getTodayStr();

    let html = '';
    for (let i = 0; i < startWeekday; i++) {
        html += `<div class="min-h-[58px] sm:min-h-[68px] rounded-xl bg-sage-tint/35"></div>`;
    }

    for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = formatDateParts(y, m, d);
        const logs = state.schedules[dateStr] || [];
        const isSelected = state.selectedCalDate === dateStr;
        const isToday = dateStr === todayStr;

        const tagsHtml = logs.slice(0, 2).map(item => {
            const st = getComboMeta(item.showId, item.song).status;
            if (st === 'full' || item.logType === 'full') {
                return `<span class="w-full px-1 py-[1px] rounded bg-emeraldok text-white text-[10.5px] font-bold truncate leading-tight">${escapeHtml(item.song)}</span>`;
            }
            if (st === 'clip' || item.logType === 'clip') {
                return `<span class="w-full px-1 py-[1px] rounded bg-sky-600 text-white text-[10.5px] font-bold truncate leading-tight">${escapeHtml(item.song)}</span>`;
            }
            return `<span class="w-full px-1 py-[1px] rounded bg-amberwarm text-white text-[10.5px] font-bold truncate leading-tight">${escapeHtml(item.song)}</span>`;
        }).join('') + (logs.length > 2 ? `<span class="text-[9px] font-mono font-bold text-forest leading-none">+${logs.length - 2}</span>` : '');

        let cellStyle = logs.length > 0
            ? 'bg-forest-mist/45 border border-forest/15'
            : 'bg-sage-tint/65 hover:bg-sage-tint';
        if (isSelected) cellStyle = 'bg-white ring-2 ring-forest shadow-2xs';

        html += `
            <button onclick="selectCalDate('${dateStr}')" class="min-h-[58px] sm:min-h-[68px] p-1 rounded-xl ${cellStyle} flex flex-col items-center justify-start gap-0.5 transition cursor-pointer overflow-hidden">
                <span class="text-[13px] font-mono font-extrabold ${isToday ? 'px-1.5 rounded-full bg-coral text-white' : 'text-sage-ink'}">${d}</span>
                <div class="w-full flex flex-col gap-0.5 mt-0.5 overflow-hidden">
                    ${tagsHtml}
                </div>
            </button>
        `;
    }
    grid.innerHTML = html;
    renderCalendarSelectedDetail();
}

function renderCalendarSelectedDetail() {
    const dateStr = state.selectedCalDate;
    const todayStr = getTodayStr();
    const logs = state.schedules[dateStr] || [];

    document.getElementById('cal-detail-date-title').textContent = dateStr;
    const relTag = document.getElementById('cal-detail-relative-tag');
    if (dateStr === todayStr) {
        relTag.textContent = '今天';
        relTag.className = 'px-2 py-0.5 rounded-full text-[11.5px] font-bold bg-coral text-white';
    } else if (dateStr > todayStr) {
        relTag.textContent = '未来排期';
        relTag.className = 'px-2 py-0.5 rounded-full text-[11.5px] font-bold bg-forest-mist text-forest';
    } else {
        relTag.textContent = '历史日期';
        relTag.className = 'px-2 py-0.5 rounded-full text-[11.5px] font-bold bg-sage-tint text-sage-muted';
    }

    document.getElementById('cal-detail-date-sub').textContent = logs.length
        ? `共 ${logs.length} 条排期/发布记录`
        : '暂无记录，可点击右侧「抽一首填这天」或「搜索补录/添加」';

    const container = document.getElementById('cal-detail-logs-container');
    if (logs.length === 0) {
        container.innerHTML = `<div class="py-5 text-center text-[13px] text-sage-muted bg-sage-tint/60 rounded-xl">这一天还没有任何排期或发布记录</div>`;
        return;
    }

    container.innerHTML = logs.map(log => {
        const meta = getComboMeta(log.showId, log.song);
        const isFull = meta.status === 'full';
        const isClip = meta.status === 'clip';
        const songDisplay = formatSongWithRequestTag(log.showId, log.song);

        return `
            <div class="px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${
                isFull ? 'bg-emeraldok-soft/60 border-emeraldok/25' : isClip ? 'bg-sky-50/70 border-sky-200' : 'bg-sage-tint/70 border-sage-border'
            }">
                <div class="min-w-0 flex-1">
                    <p class="text-[13px] font-extrabold truncate ${isFull ? 'line-through text-sage-muted' : 'text-sage-ink'}">
                        ${escapeHtml(log.showTitle)} - ${escapeHtml(songDisplay)}
                    </p>
                </div>

                <div class="flex items-center gap-1 shrink-0">
                    <button onclick="setScheduleTaskComboStatus('${dateStr}', '${log.id}', 'clip')" class="px-2 py-0.5 rounded-full text-[11.5px] font-bold transition ${isClip ? 'bg-sky-600 text-white' : 'bg-white text-sage-muted border border-sage-border'}">
                        片段
                    </button>
                    <button onclick="setScheduleTaskComboStatus('${dateStr}', '${log.id}', 'full')" class="px-2 py-0.5 rounded-full text-[11.5px] font-bold transition ${isFull ? 'bg-emeraldok text-white' : 'bg-white text-sage-muted border border-sage-border'}">
                        整曲
                    </button>
                    <button onclick="removeScheduleTask('${dateStr}', '${log.id}')" class="p-1 rounded-full hover:bg-white text-sage-muted hover:text-coral transition">
                        <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                    </button>
                </div>
            </div>
        `;
    }).join('');

    lucide.createIcons();
}

// =====================================================================
// 视图 5：曲库、换歌规则与同步/排除库（由右上角左侧滑出抽屉呼出）
// =====================================================================
function switchLibSubTab(subTab) {
    state.activeLibSubTab = subTab;
    document.querySelectorAll('.lib-subtab-btn').forEach(btn => {
        const active = btn.dataset.subtab === subTab;
        btn.className = active
            ? 'lib-subtab-btn py-1.5 px-1 rounded-xl text-[13px] font-bold bg-forest text-white transition truncate'
            : 'lib-subtab-btn py-1.5 px-1 rounded-xl text-[13px] font-semibold text-sage-muted hover:text-sage-ink transition truncate';
    });

    document.querySelectorAll('.lib-subview').forEach(el => el.classList.add('hidden'));
    document.getElementById(`subview-lib-${subTab}`).classList.remove('hidden');
    renderLibraryViews();
}

function renderLibraryViews() {
    renderBaseSongsList();
    renderShowsList();
    renderRulesList();
    renderExcludedLibraryList();
    lucide.createIcons();
}

function renderBaseSongsList() {
    document.getElementById('lib-base-count').textContent = state.baseSongs.length;
    const datalist = document.getElementById('base-songs-datalist');
    if (datalist) {
        datalist.innerHTML = state.baseSongs.map(s => `<option value="${escapeHtml(s)}">`).join('');
    }
    const listEl = document.getElementById('lib-base-songs-list');
    listEl.innerHTML = state.baseSongs.map((song, idx) => `
        <div class="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-sage-tint/70 border border-sage-border">
            <div class="flex items-center gap-2 min-w-0">
                <span class="text-[13px] font-mono font-bold text-sage-muted w-5">${idx + 1}.</span>
                <span class="text-[13px] sm:text-[15px] font-bold text-sage-ink truncate">《${escapeHtml(song)}》</span>
            </div>
            <div class="flex items-center gap-1 shrink-0">
                <button onclick="openRenameModal('base', '${escapeJs(song)}', ${idx})" class="p-1 rounded-lg hover:bg-white text-sage-muted hover:text-forest">
                    <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                </button>
                <button onclick="moveBaseSong(${idx}, -1)" ${idx === 0 ? 'disabled' : ''} class="p-1 rounded-lg hover:bg-white text-sage-muted disabled:opacity-30">
                    <i data-lucide="arrow-up" class="w-3.5 h-3.5"></i>
                </button>
                <button onclick="moveBaseSong(${idx}, 1)" ${idx === state.baseSongs.length - 1 ? 'disabled' : ''} class="p-1 rounded-lg hover:bg-white text-sage-muted disabled:opacity-30">
                    <i data-lucide="arrow-down" class="w-3.5 h-3.5"></i>
                </button>
                <button onclick="deleteBaseSong(${idx})" class="p-1 rounded-lg hover:bg-white text-sage-muted hover:text-coral">
                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
            </div>
        </div>
    `).join('');
}

async function batchImportBaseSongs() {
    const ta = document.getElementById('batch-songs-textarea');
    const lines = ta.value.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) { showToast('请输入歌曲名', 'warning'); return; }
    let added = 0;
    lines.forEach(line => {
        const clean = line.replace(/^(\d+[\.\、\)\s-]+|[-•*]\s*)/, '').replace(/^[《<【「]+|[》>】」]+$/g, '').trim();
        if (clean && !state.baseSongs.includes(clean)) { state.baseSongs.push(clean); added++; }
    });
    ta.value = '';
    await saveState();
    renderLibraryViews();
    showToast(added > 0 ? `成功添加 ${added} 首歌曲` : '歌曲均已存在', 'success');
}

async function moveBaseSong(idx, delta) {
    const target = idx + delta;
    if (target < 0 || target >= state.baseSongs.length) return;
    [state.baseSongs[idx], state.baseSongs[target]] = [state.baseSongs[target], state.baseSongs[idx]];
    await saveState();
    renderLibraryViews();
}

async function deleteBaseSong(idx) {
    state.baseSongs.splice(idx, 1);
    await saveState();
    renderLibraryViews();
}

// 场次权重档位：1=整场；0.5=半场（显示上一整场+权重，不推整数）；0=未演（不占号）
const SHOW_WEIGHT_OPTS = [
    { v: 1,    label: '整场' },
    { v: 0.5,  label: '半场' },
    { v: 0,    label: '未演' }
];

function renderShowsList() {
    document.getElementById('lib-shows-count').textContent = state.shows.length;
    const baseInp = document.getElementById('show-number-base-input');
    if (baseInp && document.activeElement !== baseInp) baseInp.value = Number(state.showNumberBase) || 1;
    const listEl = document.getElementById('lib-shows-list');
    listEl.innerHTML = state.shows.map((sh, idx) => {
        const w = getShowWeight(sh);
        const opts = SHOW_WEIGHT_OPTS.map(o =>
            `<option value="${o.v}"${Number(w) === o.v ? ' selected' : ''}>${o.label}</option>`
        ).join('');
        return `
        <div class="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-sage-tint/70 border border-sage-border">
            <div class="flex items-center gap-2 min-w-0">
                <span class="px-2 py-0.5 rounded-lg ${w >= 1 ? 'bg-forest' : 'bg-[#7A8A80]'} text-white font-mono font-bold text-[11.5px] shrink-0">${showNoText(idx)}</span>
                <span class="text-[13px] sm:text-[15px] font-bold text-sage-ink truncate">${escapeHtml(sh.title)}</span>
            </div>
            <div class="flex items-center gap-1 shrink-0">
                <select onchange="setShowWeight(${idx}, this.value)" title="这一场按几场计（未演 = 不占编号）" class="px-1 py-0.5 rounded-lg bg-white border border-sage-border text-[11.5px] font-bold text-sage-ink cursor-pointer">
                    ${opts}
                </select>
                <button onclick="openShowEditModal(${idx})" title="编辑巡演属性" class="px-2 py-0.5 rounded-lg bg-white text-forest text-[11.5px] font-bold border border-sage-border hover:bg-forest hover:text-white transition">编辑</button>
                <button onclick="openShowQuickCardModal('${sh.id}')" title="打开本场卡片" class="px-2 py-0.5 rounded-lg bg-white text-forest text-[11.5px] font-bold border border-sage-border hover:bg-forest hover:text-white transition">卡片</button>
                <button onclick="jumpToShowSetlist('${sh.id}')" class="px-2 py-0.5 rounded-lg bg-white text-forest text-[11.5px] font-bold border border-sage-border hover:bg-forest hover:text-white transition">
                    看歌单
                </button>
                <button onclick="moveShowItem(${idx}, -1)" ${idx === 0 ? 'disabled' : ''} class="p-1 rounded-lg hover:bg-white text-sage-muted disabled:opacity-30">
                    <i data-lucide="arrow-up" class="w-3.5 h-3.5"></i>
                </button>
                <button onclick="moveShowItem(${idx}, 1)" ${idx === state.shows.length - 1 ? 'disabled' : ''} class="p-1 rounded-lg hover:bg-white text-sage-muted disabled:opacity-30">
                    <i data-lucide="arrow-down" class="w-3.5 h-3.5"></i>
                </button>
                <button onclick="deleteShowItem(${idx})" class="p-1 rounded-lg hover:bg-white text-sage-muted hover:text-coral">
                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
            </div>
        </div>
    `;
    }).join('');
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// 改某场的计场权重：编号立刻全表重算
async function setShowWeight(idx, val) {
    const w = Number(val);
    if (!Number.isFinite(w) || w < 0 || w > 1) { renderShowsList(); return; }
    state.shows[idx].weight = w;
    await saveState();
    renderShowsList();
    renderLibraryViews();
    renderSetlistView();
    renderScheduleWorkspaceBoard();
    showToast(w >= 1 ? '已按整场计' : (w <= 0 ? '已标记为未演（不占编号）' : `本场按 ${w} 场计，后续编号已重算`), 'success');
}

// 编号基数：列表第 1 场的实际编号
async function setShowNumberBase(val) {
    const n = Math.floor(Number(val));
    if (!Number.isFinite(n) || n < 1) { renderShowsList(); return; }
    state.showNumberBase = n;
    await saveState();
    renderShowsList();
    renderLibraryViews();
    renderSetlistView();
    renderScheduleWorkspaceBoard();
    showToast(`列表第 1 场 = 第 ${n} 场，全部编号已重算`, 'success');
}

// =====================================================================
// 巡演场次总览（百场剪辑 sheet）
// shows[i] 新字段：date / city / venue / theme(主题及服装) / leg(站数) /
// cancelReason(未演原因)——随 shows 整包自动持久化
// =====================================================================
const SHEET_MILESTONES = [50, 100, 150, 200];
const CUT_ARC_TAGS = ['高燃', '泪目', '转折', '互动', '收官'];
let sheetFilter = 'all';
let sheetImportMode = 'paste';
let sheetImportParsed = null;

async function saveShowWorkMetaFields() {
    const sh = state.shows.find(s => s.id === activeWorkPageShowId);
    if (!sh) return;
    const val = id => ((document.getElementById(id) || {}).value || '').trim();
    const nextOutfits = {};
    ['P1', 'P2', 'P3', 'P4', 'P5'].forEach(p => {
        const v = val(`sw-outfit-${p.toLowerCase()}`);
        if (v) nextOutfits[p] = v;
    });
    sh.outfits = nextOutfits;
    sh.encore0717 = val('sw-encore-0717');
    sh.stylist = val('sw-stylist-input');
    sh.stageNote = val('sw-stagenote-input');
    sh.specialNote = val('sw-specialnote-input');
    const newLegNote = val('sw-legnote-input');
    if (sh.leg) {
        state.shows.forEach(item => {
            if (item.leg === sh.leg) {
                if (newLegNote) item.legNote = newLegNote;
                else delete item.legNote;
            }
        });
    } else {
        sh.legNote = newLegNote;
    }
    await saveState();
    renderShowWorkPage();
    renderShowsSheet();
    showToast('本场造型与特殊点已保存', 'success');
}

async function toggleWorkPageCutTag(tag) {
    const sh = state.shows.find(s => s.id === activeWorkPageShowId);
    if (!sh) return;
    if (!Array.isArray(sh.cutTags)) sh.cutTags = [];
    const i = sh.cutTags.indexOf(tag);
    if (i >= 0) sh.cutTags.splice(i, 1);
    else sh.cutTags.push(tag);
    await saveState();
    renderShowWorkPage();
    renderShowsSheet();
}

function jumpToLegChapter(legIdx) {
    const el = document.getElementById(`sheet-leg-sec-${legIdx}`);
    if (!el) return;
    // 无 window.scrollTo 环境降级为 scrollIntoView
    if (typeof window === 'undefined' || typeof window.scrollTo !== 'function') {
        if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
    }
    // 跳转偏移：避开吸顶 header 与吸顶站次标尺条，再留 10px 呼吸间距
    const header = document.querySelector('header');
    const bar = document.getElementById('shows-leg-ruler-bar');
    const headerH = header ? (header.offsetHeight || 0) : 0;
    const barH = bar ? (bar.offsetHeight || 0) : 0;
    const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    const currentY = (typeof window.scrollY === 'number' ? window.scrollY : (window.pageYOffset || 0));
    const elTop = rect ? rect.top + currentY : (el.offsetTop || 0);
    const targetY = Math.max(0, elTop - headerH - barH - 10);
    window.scrollTo({ top: targetY, behavior: 'smooth' });
}

// 单场发布统计（与场次卡片同口径：限定 + 点歌 + 常规）
function computeShowSheetStats(showId) {
    const { specials, requests, regular } = getGroupedSetlistForShow(showId);
    const songs = [...specials, ...requests.map(r => r.song), ...regular];
    const cnt = { full: 0, clip: 0, insufficient: 0, pending: 0 };
    let starCnt = 0, noteCnt = 0;
    songs.forEach(s => {
        const m = getComboMeta(showId, s);
        if (cnt[m.status] !== undefined) cnt[m.status] += 1; else cnt.pending += 1;
        if (m.isPriority) starCnt += 1;
        if ((m.highlight || '').trim()) noteCnt += 1;
    });
    return { songs: songs.length, full: cnt.full, clip: cnt.clip, insufficient: cnt.insufficient, pending: cnt.pending, published: cnt.full + cnt.clip, starCnt, noteCnt };
}

function setSheetFilter(f) {
    sheetFilter = f;
    document.querySelectorAll('.sheet-filter-pill').forEach(btn => {
        const on = btn.dataset.sheetFilter === f;
        btn.className = on
            ? 'sheet-filter-pill px-2.5 py-1 rounded-full text-[12px] font-extrabold bg-forest text-white cursor-pointer'
            : 'sheet-filter-pill px-2.5 py-1 rounded-full text-[12px] font-bold bg-sage-tint text-sage-muted hover:text-sage-ink cursor-pointer';
    });
    renderShowsSheet();
}

// ---------------- 场次工作页（全屏小 Notion） ----------------

let activeWorkPageShowId = '';

// 点行进场次工作页：全屏小 Notion（元信息 + 进度 + 亮点/随笔 + 排期流水 + 曲目清单）
function openShowWorkPage(showId) {
    if (!showId || !state.shows.some(s => s.id === showId)) return;
    if (setlistSelectState.active || schedSelectMode) return;
    activeWorkPageShowId = showId;
    renderShowWorkPage();
    const modal = document.getElementById('show-work-modal');
    if (modal) {
        modal.classList.remove('hidden');
        modal.scrollTop = 0;
    }
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

function closeShowWorkPage() {
    const modal = document.getElementById('show-work-modal');
    if (modal) modal.classList.add('hidden');
    activeWorkPageShowId = '';
}

function stepShowWorkPage(delta) {
    if (!activeWorkPageShowId) return;
    const idx = state.shows.findIndex(s => s.id === activeWorkPageShowId);
    if (idx === -1) return;
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= state.shows.length) return;
    activeWorkPageShowId = state.shows[nextIdx].id;
    renderShowWorkPage();
    const modal = document.getElementById('show-work-modal');
    if (modal) modal.scrollTop = 0;
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

(function bindShowWorkPageSwipeAndKeys() {
    let startX = 0, startY = 0, tracking = false;
    document.addEventListener('touchstart', (e) => {
        const modal = document.getElementById('show-work-modal');
        if (!modal || modal.classList.contains('hidden') || !e.touches || e.touches.length !== 1) return;
        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        tracking = true;
    }, { passive: true });

    document.addEventListener('touchend', (e) => {
        if (!tracking) return;
        tracking = false;
        const modal = document.getElementById('show-work-modal');
        if (!modal || modal.classList.contains('hidden') || !e.changedTouches || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - startX;
        const dy = e.changedTouches[0].clientY - startY;
        if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            stepShowWorkPage(dx < 0 ? 1 : -1);
        }
    }, { passive: true });

    document.addEventListener('keydown', (e) => {
        const modal = document.getElementById('show-work-modal');
        if (!modal || modal.classList.contains('hidden')) return;
        const tag = (document.activeElement && document.activeElement.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (e.key === 'ArrowLeft') { e.preventDefault(); stepShowWorkPage(-1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); stepShowWorkPage(1); }
    });
})();

function renderShowWorkPage() {
    const showId = activeWorkPageShowId;
    if (!showId) return;
    const idx = state.shows.findIndex(s => s.id === showId);
    if (idx === -1) { closeShowWorkPage(); return; }
    const sh = state.shows[idx];
    const st = computeShowSheetStats(showId);
    const cancelled = getShowWeight(sh) <= 0;

    const prevShow = idx > 0 ? state.shows[idx - 1] : null;
    const nextShow = idx < state.shows.length - 1 ? state.shows[idx + 1] : null;
    const prevBtn = document.getElementById('sw-prev-btn');
    if (prevBtn) {
        prevBtn.disabled = !prevShow;
        const prevShort = prevShow ? String(prevShow.title || '').replace(/^(\d{4}-\d{2}-\d{2}|\d{6})\s*/, '') : '';
        prevBtn.innerHTML = `<span>← ${prevShort ? escapeHtml(prevShort) : '上一场'}</span>`;
    }
    const nextBtn = document.getElementById('sw-next-btn');
    if (nextBtn) {
        nextBtn.disabled = !nextShow;
        const nextShort = nextShow ? String(nextShow.title || '').replace(/^(\d{4}-\d{2}-\d{2}|\d{6})\s*/, '') : '';
        nextBtn.innerHTML = `<span>${nextShort ? escapeHtml(nextShort) : '下一场'} →</span>`;
    }

    const noPill = document.getElementById('sw-no-pill');
    if (noPill) noPill.textContent = showNoText(idx);
    const titleEl = document.getElementById('sw-title');
    if (titleEl) titleEl.textContent = sh.title || '--';

    // 元信息行：日期 / 城市·场馆 / 站数 / 未演原因
    const metaEl = document.getElementById('sw-meta-line');
    if (metaEl) {
        const bits = [];
        if (sh.date) bits.push(`<span class="font-mono">${escapeHtml(sh.date)}</span>`);
        if (sh.city || sh.venue) bits.push(`<span>${escapeHtml([sh.city, sh.venue].filter(Boolean).join(' · '))}</span>`);
        if (sh.leg) bits.push(`<span>${escapeHtml(sh.leg)}</span>`);
        if (cancelled && sh.cancelReason) bits.push(`<span class="text-[#8C3B42] font-bold">未演 · ${escapeHtml(sh.cancelReason)}</span>`);
        metaEl.innerHTML = bits.join('') || '<span>暂无巡演属性</span>';
    }

    // 填充工作页造型与特殊点输入框（空值自动回显延续造型，新换造型高亮强调色）
    const curShowIdx = state.shows.findIndex(x => x.id === sh.id);
    const out = sh.outfits || {};
    const baseInputCls = 'bg-sage-tint border border-sage-border rounded-lg px-2 py-1 text-[12px] font-bold text-sage-ink placeholder:text-sage-muted/85 focus:outline-none focus:bg-white focus:border-forest transition-colors';
    const partChangedCls = 'bg-[#F6E7B6]/75 border border-[#C89B3C] rounded-lg px-2 py-1 text-[12px] font-extrabold text-[#6E4B0E] placeholder:text-sage-muted/85 focus:outline-none focus:border-[#9A721E] transition-colors';
    const encoreChangedCls = 'bg-[#E0F2F1] border border-[#35978F] rounded-lg px-2 py-1 text-[12px] font-extrabold text-[#114B47] placeholder:text-sage-muted/85 focus:outline-none focus:border-[#1D6F68] transition-colors';
    ['P1', 'P2', 'P3', 'P4', 'P5'].forEach(p => {
        const el = document.getElementById(`sw-outfit-${p.toLowerCase()}`);
        if (!el) return;
        let inherited = '';
        for (let i = curShowIdx - 1; i >= 0; i--) {
            const prevVal = ((state.shows[i].outfits || {})[p] || '').trim();
            if (prevVal) { inherited = prevVal; break; }
        }
        el.placeholder = inherited || '暂无记录';
        if (document.activeElement !== el) {
            el.value = out[p] || '';
        }
        el.className = (el.value || '').trim() ? partChangedCls : baseInputCls;
        el.oninput = () => {
            el.className = (el.value || '').trim() ? partChangedCls : baseInputCls;
        };
    });
    const encEl = document.getElementById('sw-encore-0717');
    if (encEl) {
        let prevEncore = '';
        for (let i = curShowIdx - 1; i >= 0; i--) {
            const v = (state.shows[i].encore0717 || '').trim();
            if (v) { prevEncore = v; break; }
        }
        encEl.placeholder = prevEncore || '如：长披风';
        if (document.activeElement !== encEl) {
            encEl.value = sh.encore0717 || '';
        }
        const updateEncStyle = () => {
            const curVal = (encEl.value || '').trim();
            const isNew = Boolean(curVal) && curVal !== prevEncore;
            encEl.className = isNew ? encoreChangedCls : baseInputCls;
        };
        updateEncStyle();
        encEl.oninput = updateEncStyle;
    }
    const styEl = document.getElementById('sw-stylist-input');
    if (styEl && document.activeElement !== styEl) styEl.value = sh.stylist || '';
    const stgEl = document.getElementById('sw-stagenote-input');
    if (stgEl && document.activeElement !== stgEl) stgEl.value = sh.stageNote || '';
    const legNoteEl = document.getElementById('sw-legnote-input');
    if (legNoteEl && document.activeElement !== legNoteEl) {
        const sameLegNote = sh.legNote || (state.shows.find(x => x.leg === sh.leg && x.legNote)?.legNote || '');
        legNoteEl.value = sameLegNote;
    }
    const spNoteEl = document.getElementById('sw-specialnote-input');
    if (spNoteEl && document.activeElement !== spNoteEl) spNoteEl.value = sh.specialNote || '';

    const tagsRow = document.getElementById('sw-cut-tags-row');
    if (tagsRow) {
        const activeTags = Array.isArray(sh.cutTags) ? sh.cutTags : [];
        tagsRow.innerHTML = `<span class="text-[11px] font-bold text-sage-muted mr-0.5">叙事篇章：</span>` +
            CUT_ARC_TAGS.map(tag => {
                const on = activeTags.includes(tag);
                return `<button type="button" onclick="toggleWorkPageCutTag('${escapeJs(tag)}')" class="px-2 py-0.5 rounded-full text-[11px] font-extrabold border transition cursor-pointer ${on ? 'bg-forest text-white border-forest' : 'bg-white text-sage-muted border-sage-border hover:text-sage-ink'}">${escapeHtml(tag)}</button>`;
            }).join('');
    }

    // 三段进度条：整 / 片 / 缺（未发不上色，剩余留白）
    const total = st.songs || 0;
    const pct = n => total ? Math.round((n / total) * 100) : 0;
    const barFull = document.getElementById('sw-bar-full');
    const barClip = document.getElementById('sw-bar-clip');
    const barInsuff = document.getElementById('sw-bar-insuff');
    if (barFull) barFull.style.width = pct(st.full) + '%';
    if (barClip) barClip.style.width = pct(st.clip) + '%';
    if (barInsuff) barInsuff.style.width = pct(st.insufficient) + '%';
    const progEl = document.getElementById('sw-progress-text');
    if (progEl) progEl.textContent = total ? `${st.published}/${total}` : '空场';
    const countsEl = document.getElementById('sw-counts-row');
    if (countsEl) {
        countsEl.innerHTML = [
            `<span class="text-[#1D4735] font-extrabold">整曲 ${st.full}</span>`,
            `<span class="text-[#2B5B75]">片段 ${st.clip}</span>`,
            `<span class="text-[#8C3B42]">缺失 ${st.insufficient}</span>`,
            `<span class="text-[#3A4D43]">未发 ${st.pending}</span>`,
            `<span>星标 ${st.starCnt} · 亮点 ${st.noteCnt}</span>`
        ].join('');
    }

    // 亮点总结 / 散场随笔
    const noteTa = document.getElementById('sw-note-input');
    if (noteTa && document.activeElement !== noteTa) noteTa.value = state.showNotes[showId] || '';
    const rawTa = document.getElementById('sw-raw-input');
    if (rawTa && document.activeElement !== rawTa) rawTa.value = state.showCasualNotes[showId] || '';

    renderWorkSchedList(showId);
    renderWorkNotedPanel(showId);
    renderWorkSongsList();
}

// 亮点面板：只列有备注或星标的歌（工作页曲目清单上方的独立面板），点行开歌曲小卡片
function renderWorkNotedPanel(showId) {
    const panel = document.getElementById('sw-noted-panel');
    const listEl = document.getElementById('sw-noted-list');
    const cntEl = document.getElementById('sw-noted-count');
    if (!panel || !listEl) return;
    const noted = getWorkSongRows(showId).filter(r => {
        const m = getComboMeta(showId, r.song);
        return m.isPriority || (m.highlight || '').trim();
    });
    if (cntEl) cntEl.textContent = `${noted.length} 首`;
    if (!noted.length) {
        panel.classList.add('hidden');
        listEl.innerHTML = '';
        return;
    }
    panel.classList.remove('hidden');
    const chipCls = { full: 'sheet-chip sheet-chip-full', clip: 'sheet-chip sheet-chip-clip', insufficient: 'sheet-chip sheet-chip-insufficient', pending: 'sheet-chip sheet-chip-pending' };
    const chipTxt = { full: '整曲', clip: '片段', insufficient: '缺失', pending: '未发' };
    listEl.innerHTML = noted.map(r => {
        const m = getComboMeta(showId, r.song);
        const hl = (m.highlight || '').trim();
        return `
        <button type="button" data-sw-song="${escapeHtml(r.song)}" onclick="openSongQuickCardModal('${showId}', this.dataset.swSong)" class="sw-noted-row w-full text-left flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#FBF6EA] border border-[#EAD9B4] cursor-pointer hover:border-[#D9BC7E] transition">
            <span class="text-[12.5px] font-extrabold text-sage-ink shrink-0">${escapeHtml(r.song)}</span>
            ${m.isPriority ? '<i data-lucide="star" class="w-3.5 h-3.5 text-[#D97706] fill-current shrink-0"></i>' : ''}
            ${hl ? `<span class="text-[11.5px] text-sage-muted truncate min-w-0 flex-1">💡 ${escapeHtml(hl)}</span>` : '<span class="flex-1 min-w-0"></span>'}
            <span class="${chipCls[m.status] || chipCls.pending} shrink-0">${chipTxt[m.status] || '未发'}</span>
        </button>
    `;
    }).join('');
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// 曲目清单统一行序：限定 > 点歌 > 常规（亮点面板与主清单共用）
function getWorkSongRows(showId) {
    const { specials, requests, regular } = getGroupedSetlistForShow(showId);
    return [
        ...specials.map(s => ({ song: s, group: '限定' })),
        ...requests.map(r => ({ song: r.song, group: `点歌${r.order}` })),
        ...regular.map(s => ({ song: s, group: '' }))
    ];
}

// 排期与发布流水：遍历排期表过滤本场
function renderWorkSchedList(showId) {
    const listEl = document.getElementById('sw-sched-list');
    const cntEl = document.getElementById('sw-sched-count');
    if (!listEl) return;
    const items = [];
    Object.keys(state.schedules || {}).sort().forEach(dateStr => {
        (state.schedules[dateStr] || []).forEach(it => {
            if (!it || it.showId !== showId) return;
            const m = getComboMeta(showId, it.song || '');
            const lt = it.logType;
            const status = (m.status === 'full' || m.status === 'clip') ? m.status
                : ((lt === 'full' || lt === 'clip') ? lt : m.status);
            items.push({ dateStr, song: it.song || '--', status });
        });
    });
    if (cntEl) cntEl.textContent = `${items.length} 条`;
    if (!items.length) {
        listEl.innerHTML = `<p class="text-[12px] text-sage-muted px-1">本场还没有排期记录。去「排期工作台」把这首歌排上日程吧。</p>`;
        return;
    }
    const chipCls = { full: 'sheet-chip sheet-chip-full', clip: 'sheet-chip sheet-chip-clip', insufficient: 'sheet-chip sheet-chip-insufficient', pending: 'sheet-chip sheet-chip-pending' };
    const chipTxt = { full: '整曲', clip: '片段', insufficient: '缺失', pending: '未发' };
    listEl.innerHTML = items.map(it => `
        <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-sage-tint/70 border border-sage-border">
            <span class="font-mono text-[11.5px] font-bold text-sage-muted shrink-0">${escapeHtml(it.dateStr)}</span>
            <span class="text-[12.5px] font-bold text-sage-ink truncate min-w-0 flex-1">${escapeHtml(it.song)}</span>
            <span class="${chipCls[it.status] || chipCls.pending}">${chipTxt[it.status] || '未发'}</span>
        </div>
    `).join('');
}

// 曲目清单：全部平铺一行一首（歌名+红点 + 组别 + 星标 + 状态键），点歌名开歌曲小卡片改备注
function renderWorkSongsList() {
    const listEl = document.getElementById('sw-songs-list');
    if (!listEl) return;
    const showId = activeWorkPageShowId;
    if (!showId) return;
    const rows = getWorkSongRows(showId);
    const STATUS_KEYS = [
        { key: 'pending', label: '未发', cls: 'is-on-pending' },
        { key: 'insufficient', label: '缺失', cls: 'is-on-insufficient' },
        { key: 'clip', label: '片段', cls: 'is-on-clip' },
        { key: 'full', label: '整曲已发', cls: 'is-on-full' }
    ];
    listEl.innerHTML = rows.map(r => {
        const m = getComboMeta(showId, r.song);
        const keys = STATUS_KEYS.map(k =>
            `<button type="button" onclick="setWorkPageStatus('${showId}', this.closest('[data-sw-song]').dataset.swSong, '${k.key}')" class="sqc-status-key${m.status === k.key ? ' ' + k.cls : ''}">${k.label}</button>`
        ).join('');
        const hasNote = Boolean((m.highlight || '').trim());
        return `
        <div data-sw-song="${escapeHtml(r.song)}" class="sw-song-row flex flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-1.5 rounded-xl border border-sage-border bg-sage-tint/50">
            <button type="button" onclick="openSongQuickCardModal('${showId}', this.closest('[data-sw-song]').dataset.swSong)" title="开歌曲小卡片（备注 / 详情）" class="flex items-center gap-1.5 min-w-0 max-w-full cursor-pointer hover:text-forest active:text-forest transition">
                <span class="text-[13px] font-extrabold text-sage-ink truncate min-w-0">${escapeHtml(r.song)}</span>
                ${hasNote ? '<span class="sw-note-dot" title="有亮点备注"></span>' : ''}
            </button>
            ${r.group ? `<span class="text-[10.5px] font-bold text-sage-muted bg-white border border-sage-border rounded px-1.5 py-px shrink-0">${escapeHtml(r.group)}</span>` : ''}
            <button type="button" onclick="toggleWorkPageStar('${showId}', this.closest('[data-sw-song]').dataset.swSong)" title="星标开关" class="shrink-0 p-1 rounded-lg transition ${m.isPriority ? 'text-[#D97706]' : 'text-sage-muted/50 hover:text-sage-muted'}">
                <i data-lucide="star" class="w-4 h-4 ${m.isPriority ? 'fill-current' : ''}"></i>
            </button>
            <div class="sw-song-keys">${keys}</div>
        </div>
    `;
    }).join('');
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// 行内改状态：语义与 setSongQuickCardStatus 一致（点当前档不做事），但不重开快卡，原地刷新
async function setWorkPageStatus(showId, song, statusKey) {
    if (!showId || !song || !statusKey) return;
    const meta = getComboMeta(showId, song);
    if (meta.status === statusKey) return;

    updateComboMeta(showId, song, { status: statusKey, snoozeUntil: null });
    const logType = statusKey === 'full' ? 'full' : (statusKey === 'clip' ? 'clip' : 'planned');
    Object.keys(state.schedules || {}).forEach(d => {
        (state.schedules[d] || []).forEach(t => {
            if (t && t.showId === showId && t.song === song) t.logType = logType;
        });
    });

    await saveState();
    renderWorkSongsList();
    renderShowWorkPage();
    renderSetlistView();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    renderFocusBannerAndInventory();
    updateDrawMetrics();
    renderShowsSheet();

    const label = (SETLIST_STATUS_OPTIONS.find(o => o.key === statusKey) || {}).title || statusKey;
    showToast(`《${song}》已标为「${label}」`, 'success');
}

async function toggleWorkPageStar(showId, song) {
    if (!showId || !song) return;
    const prev = getComboMeta(showId, song);
    const nextStar = !prev.isPriority;
    updateComboMeta(showId, song, { isPriority: nextStar });
    await saveState();
    renderWorkSongsList();
    renderShowWorkPage();
    renderSetlistView();
    renderScheduleWorkspaceBoard();
    updateDrawMetrics();
    renderShowsSheet();
    showToast(nextStar ? `已为《${song}》加上星标` : `已取消《${song}》星标`, 'success');
}

// 亮点总结（showNotes）+ 散场随笔（showCasualNotes）一起保存，两处与当日记录/歌单页同源
async function saveShowWorkNotes() {
    const showId = activeWorkPageShowId;
    if (!showId) return;
    const noteTa = document.getElementById('sw-note-input');
    const rawTa = document.getElementById('sw-raw-input');
    const noteText = ((noteTa && noteTa.value) || '').trim();
    const rawText = ((rawTa && rawTa.value) || '').trim();

    if (noteText) state.showNotes[showId] = noteText; else delete state.showNotes[showId];
    if (rawText) state.showCasualNotes[showId] = rawText; else delete state.showCasualNotes[showId];

    // 其他页正在显示同一场的话，文本框跟着同步
    if (state.selectedSetlistShowId === showId) {
        const a = document.getElementById('setlist-diary-textarea');
        const b = document.getElementById('setlist-casual-textarea');
        if (a && document.activeElement !== a) a.value = noteText;
        if (b && document.activeElement !== b) b.value = rawText;
    }
    if (state.selectedNotesShowId === showId) {
        const a = document.getElementById('notes-freeform-textarea');
        const b = document.getElementById('notes-casual-jotting-textarea');
        if (a && document.activeElement !== a) a.value = noteText;
        if (b && document.activeElement !== b) b.value = rawText;
    }

    await saveState();
    renderSetlistView();
    renderScheduleWorkspaceBoard();
    renderShowsSheet();
    showToast('本场记录已保存（亮点总结 + 散场随笔）', 'success');
}

function jumpShowWorkSetlist() {
    if (!activeWorkPageShowId) return;
    state.selectedSetlistShowId = activeWorkPageShowId;
    closeShowWorkPage();
    switchMainTab('setlist');
}

function getShowHighlightSongsSummary(showId) {
    const { specials, requests, regular } = getGroupedSetlistForShow(showId);
    const all = [...specials, ...requests.map(r => r.song), ...regular];
    const items = [];
    all.forEach(s => {
        const m = getComboMeta(showId, s);
        const hl = (m.highlight || '').trim();
        if (hl || m.isPriority) {
            items.push({ song: s, note: hl, isPriority: Boolean(m.isPriority) });
        }
    });
    return items;
}

function formatOutfitsPartText(outfits) {
    if (!outfits || typeof outfits !== 'object') return '';
    return ['P1', 'P2', 'P3', 'P4', 'P5']
        .filter(k => Boolean((outfits[k] || '').trim()))
        .map(k => `${k}·${String(outfits[k]).trim()}`)
        .join(' · ');
}

// 站次标尺左右小三角：按可见宽度平滑滚动一屏（约 70%，至少 180px）
function scrollLegRuler(dir) {
    const ruler = document.getElementById('shows-leg-ruler');
    if (!ruler) return;
    bindLegRulerArrowEvents();
    const maxScroll = Math.max(0, (ruler.scrollWidth || 0) - (ruler.clientWidth || 0));
    const step = Math.max(180, Math.round((ruler.clientWidth || 0) * 0.7));
    const target = Math.max(0, Math.min(maxScroll, (ruler.scrollLeft || 0) + (dir < 0 ? -step : step)));
    if (typeof ruler.scrollTo === 'function') ruler.scrollTo({ left: target, behavior: 'smooth' });
    else ruler.scrollLeft = target;
    if (typeof setTimeout === 'function') setTimeout(updateLegRulerArrows, 320);
    updateLegRulerArrows();
}

// 根据横向滚动位置刷新左右三角可用状态（到边/无溢出时变灰禁用）
function updateLegRulerArrows() {
    const ruler = document.getElementById('shows-leg-ruler');
    const prevBtn = document.getElementById('shows-leg-ruler-prev');
    const nextBtn = document.getElementById('shows-leg-ruler-next');
    // 吸顶标尺条 top 跟随全局 header 实时高度（header 为 sticky top-0 z-30）
    const bar = document.getElementById('shows-leg-ruler-bar');
    if (bar) {
        const header = document.querySelector('header');
        if (header) bar.style.top = `${header.offsetHeight || 0}px`;
    }
    if (!ruler) return;
    const maxScroll = Math.max(0, (ruler.scrollWidth || 0) - (ruler.clientWidth || 0));
    const pos = Math.max(0, ruler.scrollLeft || 0);
    const hasOverflow = maxScroll > 2;
    if (prevBtn) prevBtn.disabled = !hasOverflow || pos <= 1;
    if (nextBtn) nextBtn.disabled = !hasOverflow || pos >= maxScroll - 1;
}

// 绑定标尺滚动与窗口缩放时的三角状态刷新（resize 只绑一次）
function bindLegRulerArrowEvents() {
    const ruler = document.getElementById('shows-leg-ruler');
    if (ruler && ruler.onscroll !== updateLegRulerArrows) ruler.onscroll = updateLegRulerArrows;
    if (typeof window !== 'undefined' && window.addEventListener && !window.__legRulerArrowBound) {
        window.__legRulerArrowBound = true;
        window.addEventListener('resize', updateLegRulerArrows);
    }
}

function renderShowsSheet() {
    if (typeof repairDuplicateAndSortShows === 'function' && repairDuplicateAndSortShows()) {
        saveState();
    }
    const listEl = document.getElementById('shows-sheet-list');
    const rulerEl = document.getElementById('shows-leg-ruler');
    if (!listEl) return;
    const searchInp = document.getElementById('sheet-search-input');
    const q = ((searchInp && searchInp.value) || '').trim().toLowerCase();

    if (!state.shows.length) {
        if (rulerEl) rulerEl.innerHTML = '';
        bindLegRulerArrowEvents();
        updateLegRulerArrows();
        listEl.innerHTML = `<div class="bg-white rounded-2xl p-6 border border-sage-border text-center text-[13px] text-sage-muted">还没有场次。点右上角「导入」，把巡演表或 JSON 增量包导入即可建全表。</div>`;
        return;
    }

    let cancelCnt = 0, partOutfitCnt = 0, specialCnt = 0;
    let prevEncore = '';
    const enriched = state.shows.map((sh, idx) => {
        const st = computeShowSheetStats(sh.id);
        const cancelled = getShowWeight(sh) <= 0;
        const no = getShowDisplayNo(idx);
        const intNo = Math.floor(no + 1e-9);
        const isMilestone = !cancelled && SHEET_MILESTONES.includes(intNo);
        const showNote = (state.showNotes[sh.id] || '').trim();
        const hlSongs = getShowHighlightSongsSummary(sh.id);
        const partOutfitText = formatOutfitsPartText(sh.outfits);
        const hasPartOutfit = Boolean(partOutfitText);
        const encore = (sh.encore0717 || '').trim();
        const isEncoreChanged = Boolean(encore) && encore !== prevEncore;
        if (encore) prevEncore = encore;

        const specialNote = (sh.specialNote || '').trim();
        const stageNote = (sh.stageNote || '').trim();
        const stylist = (sh.stylist || '').trim();
        const cutTags = Array.isArray(sh.cutTags) ? sh.cutTags : [];
        const hasSpecialOrHighlight = Boolean(specialNote) || Boolean(stageNote) || Boolean(showNote) || hlSongs.length > 0 || isMilestone || (cancelled && Boolean(sh.cancelReason));

        if (cancelled) cancelCnt++;
        if (hasPartOutfit) partOutfitCnt++;
        if (hasSpecialOrHighlight) specialCnt++;

        return {
            sh, idx, st, cancelled, no, intNo, isMilestone, showNote, hlSongs,
            partOutfitText, hasPartOutfit, encore, isEncoreChanged,
            specialNote, stageNote, stylist, cutTags, hasSpecialOrHighlight
        };
    });

    const sumEl = document.getElementById('shows-sheet-summary');
    if (sumEl) {
        sumEl.textContent = `共 ${state.shows.length} 场（未演 ${cancelCnt}）· 🧥 换装记录 ${partOutfitCnt} 场 · 📌 特殊点/亮点 ${specialCnt} 场`;
    }

    // 按站（leg）聚合章节
    const chapters = [];
    const chapterMap = new Map();
    enriched.forEach(item => {
        const legName = (item.sh.leg || '').trim() || '未分组站次';
        if (!chapterMap.has(legName)) {
            const ch = { idx: chapters.length, leg: legName, legNote: '', items: [] };
            chapterMap.set(legName, ch);
            chapters.push(ch);
        }
        const ch = chapterMap.get(legName);
        if (!ch.legNote && item.sh.legNote) ch.legNote = String(item.sh.legNote).trim();
        ch.items.push(item);
    });

    // 站次倒序展示：最新一站（第十九站）在最上面，第一站（广州）在最下面；各站内场次仍保持时间升序
    chapters.reverse();
    chapters.forEach((ch, i) => { ch.idx = i; });

    // 渲染顶部 19 站锚点标尺
    if (rulerEl) {
        rulerEl.innerHTML = chapters.map(ch => {
            const firstCity = (ch.items.find(x => x.sh.city)?.sh.city || '').trim();
            const hasHl = Boolean(ch.legNote) || ch.items.some(x => x.hasSpecialOrHighlight);
            const hasOutfit = ch.items.some(x => x.hasPartOutfit);
            const hasMilestone = ch.items.some(x => x.isMilestone);
            const hasCancel = ch.items.some(x => x.cancelled && x.sh.cancelReason);

            const cls = hasHl ? 'ruler-pill has-highlight' : 'ruler-pill';
            const badges = [
                hasOutfit ? '🧥' : '',
                hasMilestone ? '★100' : '',
                hasCancel ? '⚡' : ''
            ].filter(Boolean).join('');

            return `<button type="button" onclick="jumpToLegChapter(${ch.idx})" class="${cls}">${escapeHtml(ch.leg)}${firstCity ? `·${escapeHtml(firstCity)}` : ''}${badges ? ` ${badges}` : ''}</button>`;
        }).join('');
        bindLegRulerArrowEvents();
        updateLegRulerArrows();
    }

    // 过滤 & 渲染各站 B1 分列轨道卡片
    let chaptersHtml = '';
    chapters.forEach(ch => {
        const filteredItems = ch.items.filter(it => {
            if (sheetFilter === 'outfit' && !it.hasPartOutfit) return false;
            if (sheetFilter === 'highlight' && !it.hasSpecialOrHighlight && !ch.legNote) return false;
            if (q) {
                const songStr = it.hlSongs.map(x => `${x.song} ${x.note}`).join(' ');
                const hay = [
                    it.sh.title, it.sh.date, it.sh.city, it.sh.venue, it.sh.leg, ch.legNote,
                    it.partOutfitText, it.encore, it.stylist, it.specialNote, it.stageNote,
                    it.sh.cancelReason, it.showNote, it.cutTags.join(' '), songStr,
                    showNoText(it.idx), formatShowNo(it.no)
                ].map(v => v || '').join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        if (filteredItems.length === 0) return;

        const cities = Array.from(new Set(ch.items.map(x => x.sh.city).filter(Boolean))).join(' / ');
        const venues = Array.from(new Set(ch.items.map(x => x.sh.venue).filter(Boolean))).join(' · ');
        const dates = ch.items.map(x => x.sh.date).filter(Boolean);
        const dateSpan = dates.length > 1 ? `${dates[0].slice(5)} ~ ${dates[dates.length - 1].slice(5)}` : (dates[0] ? dates[0].slice(5) : '');
        const actCnt = ch.items.filter(x => !x.cancelled).length;
        const cnlCnt = ch.items.filter(x => x.cancelled).length;
        const countMeta = cnlCnt > 0 ? `实演 ${actCnt} 场 / 未演 ${cnlCnt} 场` : `共 ${actCnt} 场`;

        const rowsHtml = filteredItems.map(it => {
            const {
                sh, idx, st, cancelled, intNo, isMilestone, showNote, hlSongs,
                partOutfitText, hasPartOutfit, encore, isEncoreChanged,
                specialNote, stageNote, stylist, cutTags
            } = it;

            const shortTitle = (sh.title || '').replace(/^\d{4}-\d{2}-\d{2}\s*/, '');
            const rowCls = cancelled
                ? 'b1-show-row sheet-cancelled'
                : (isMilestone ? 'b1-show-row sheet-milestone' : 'b1-show-row');

            const songSnippets = hlSongs.slice(0, 4).map(hs =>
                `${escapeHtml(hs.song)}${hs.note ? `(${escapeHtml(hs.note)})` : ''}`
            ).join('、') + (hlSongs.length > 4 ? ` 等${hlSongs.length}首` : '');

            const arcTagsHtml = cutTags.map(t => `<span class="cut-arc-tag">${escapeHtml(t)}</span>`).join('');

            // 中间区左侧：特殊点 + 加歌 + 亮点总结 + 亮点曲（占最大宽度）
            const midLeftBits = [];
            if (cancelled && sh.cancelReason) {
                midLeftBits.push(`<span class="text-[11.5px] font-extrabold text-[#8C3B42]">✕ ${escapeHtml(sh.cancelReason)}</span>`);
            }
            if (specialNote) {
                midLeftBits.push(`<span class="special-point-pill">📌 ${escapeHtml(specialNote)}</span>`);
            }
            if (stageNote) {
                midLeftBits.push(`<span class="text-[11.5px] font-bold text-forest bg-forest-mist px-1.5 py-px rounded">🎤 ${escapeHtml(stageNote)}</span>`);
            }
            if (isMilestone) {
                midLeftBits.push(`<span class="sheet-milestone-tag">★ 第 ${intNo} 场里程碑</span>`);
            }
            if (arcTagsHtml) {
                midLeftBits.push(arcTagsHtml);
            }
            if (showNote) {
                midLeftBits.push(`<span class="text-[12px] text-sage-ink">📝 ${escapeHtml(showNote)}</span>`);
            }
            if (songSnippets) {
                midLeftBits.push(`<span class="text-[11.5px] text-sage-muted truncate">🎵 ${songSnippets}</span>`);
            }
            if (!cancelled && st.published > 0) {
                midLeftBits.push(`<span class="text-[10.5px] font-mono font-bold text-sage-muted">已剪${st.published}</span>`);
            }

            // 右侧独立轨道：返场服装框（去掉 0717: 前缀） + 造型师
            const encoreHtml = encore
                ? (isEncoreChanged
                    ? `<span class="encore-new-badge"><span class="text-[10px] leading-none">🧥</span><span>${escapeHtml(encore)}</span></span>`
                    : `<span class="encore-same-box">${escapeHtml(encore)}</span>`)
                : '';
            const stylistHtml = stylist ? `<span class="stylist-plain-tag">${escapeHtml(stylist)}</span>` : '';

            return `
                <div class="${rowCls}" onclick="openShowWorkPage('${sh.id}')">
                    <!-- 第1列：编号 + 场次（加宽适配三位数场次） -->
                    <div class="flex items-center gap-1.5 min-w-0">
                        <span class="px-2 py-0.5 rounded-md ${cancelled ? 'bg-[#7A8A80]' : 'bg-forest'} text-white font-mono font-bold text-[11px] shrink-0">${showNoText(idx)}</span>
                        <span class="text-[13px] font-extrabold text-sage-ink whitespace-nowrap">${escapeHtml(shortTitle)}</span>
                    </div>

                    <!-- 第2列：特殊点与亮点（占比较长） + P1~P5 换装（靠最右边，无换装不显示） -->
                    <div class="b1-mid-zone">
                        <div class="flex items-center gap-1.5 flex-wrap min-w-0 flex-1">
                            ${midLeftBits.join('')}
                        </div>
                        ${hasPartOutfit ? `<span class="outfit-part-badge"><span class="text-[10px] leading-none">🧥</span><span>${escapeHtml(partOutfitText)}</span></span>` : ''}
                    </div>

                    <!-- 第3列：返场服装框 · 造型师 -->
                    <div class="b1-right-zone">
                        ${encoreHtml}
                        ${stylistHtml}
                    </div>
                </div>
            `;
        }).join('');

        const subMetaParts = [venues, dateSpan, countMeta].filter(Boolean).join(' · ');

        chaptersHtml += `
            <div id="sheet-leg-sec-${ch.idx}" class="leg-chapter-box">
                <div class="flex flex-col gap-0.5 pb-2 border-b border-sage-border/80">
                    <div class="flex items-baseline gap-2 flex-wrap">
                        <span class="text-[15px] font-extrabold text-forest">📍 ${escapeHtml(ch.leg)}${cities ? ` · ${escapeHtml(cities)}` : ''}</span>
                        ${ch.legNote ? `<span class="text-sage-border font-normal">｜</span><span class="text-[15px] font-extrabold text-sage-ink">${escapeHtml(ch.legNote)}</span>` : ''}
                    </div>
                    ${subMetaParts ? `<div class="text-[11.5px] text-sage-muted pl-5">${escapeHtml(subMetaParts)}</div>` : ''}
                </div>
                <div class="flex flex-col gap-1.5">${rowsHtml}</div>
            </div>
        `;
    });

    listEl.innerHTML = chaptersHtml || `<div class="bg-white rounded-2xl p-6 border border-sage-border text-center text-[13px] text-sage-muted">当前筛选或搜索下没有匹配场次。</div>`;
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// ---------------- 批量导入（表格粘贴 / JSON 增量包） ----------------

function openShowImportModal(mode) {
    setShowImportMode(mode || 'paste');
    const inp = document.getElementById('show-import-input');
    if (inp) inp.value = '';
    const chk = document.getElementById('show-import-append-check');
    if (chk) chk.checked = false;
    sheetImportParsed = null;
    const pv = document.getElementById('show-import-preview');
    if (pv) { pv.classList.add('hidden'); pv.innerHTML = ''; }
    const modal = document.getElementById('show-import-modal');
    if (modal) modal.classList.remove('hidden');
}

function closeShowImportModal() {
    const modal = document.getElementById('show-import-modal');
    if (modal) modal.classList.add('hidden');
}

function setShowImportMode(m) {
    sheetImportMode = m === 'json' ? 'json' : 'paste';
    const pBtn = document.getElementById('imp-mode-paste-btn');
    const jBtn = document.getElementById('imp-mode-json-btn');
    if (pBtn) pBtn.className = sheetImportMode === 'paste'
        ? 'py-1.5 px-2.5 rounded-lg text-[13px] font-extrabold bg-forest text-white shadow-2xs transition'
        : 'py-1.5 px-2.5 rounded-lg text-[13px] font-bold text-sage-muted hover:text-sage-ink transition';
    if (jBtn) jBtn.className = sheetImportMode === 'json'
        ? 'py-1.5 px-2.5 rounded-lg text-[13px] font-extrabold bg-forest text-white shadow-2xs transition'
        : 'py-1.5 px-2.5 rounded-lg text-[13px] font-bold text-sage-muted hover:text-sage-ink transition';
    const hint = document.getElementById('show-import-hint');
    const inp = document.getElementById('show-import-input');
    if (hint) {
        hint.innerHTML = sheetImportMode === 'paste'
            ? '把巡演表区域直接复制粘贴进来（Excel 复制自带 Tab 分列）。自动识别：日期 / 主题 / 城市 / 场馆 / 站数；含「退票 / 取消 / 未演」的行自动标未演并记录原因。粘贴后先看下方解析预览。'
            : '粘贴 JSON 增量包（数组），约定 schema：<code class="bg-sage-tint px-1 rounded">[{"no": 108.33, "date":"2026-03-29", "city":"广州", "venue":"…", "theme":"…", "leg":"第九站", "weight":0, "cancelReason":"退票"}]</code>。no = 走表编号（可用 index 按位置匹配）；只合并这些字段，绝不动歌单/排期数据。';
    }
    if (inp) inp.placeholder = sheetImportMode === 'paste' ? '在此粘贴表格区域...' : '[{"no":99,"date":"2026-03-28","city":"赣州","venue":"赣州体育中心"}]';
    renderShowImportPreview();
}

// 单行解析：Tab 或连续空格分列；日期 / 站数 / 场馆 / 退票 用模式识别，剩下里挑主题与城市
function parseShowSheetLine(line) {
    const cells = line.includes('\t') ? line.split(/\t+/) : line.split(/\s{2,}/);
    const row = { date: '', theme: '', city: '', venue: '', leg: '', weight: 1, hasWeight: false, cancelReason: '', refNo: null, raw: line.trim() };
    const used = new Array(cells.length).fill(false);
    let m;
    cells.forEach((c, i) => {
        const cell = (c || '').trim();
        if (!cell) { used[i] = true; return; }
        if (!row.date && (m = cell.match(/(\d{4})\s*[./\-年]\s*(\d{1,2})\s*[./\-月]?\s*(\d{1,2})/))) {
            row.date = `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
            used[i] = true; return;
        }
        if (!row.leg && /第[0-9一二三四五六七八九十百]+站/.test(cell)) {
            row.leg = (cell.match(/第[0-9一二三四五六七八九十百]+站/) || [''])[0];
            used[i] = true; return;
        }
        if (!row.venue && /(中心|体育馆|体育场|大剧院|剧院|音乐厅|会展|艺术中心)/.test(cell) && cell.length >= 4) {
            row.venue = cell; used[i] = true; return;
        }
        if (/(退票|取消|未演|停演)/.test(cell)) {
            row.weight = 0;
            row.hasWeight = true;
            row.cancelReason = row.cancelReason || cell;
            used[i] = true; return;
        }
        if (row.refNo === null && /^第?\d+场?$/.test(cell)) {
            row.refNo = parseInt(cell.replace(/\D/g, ''), 10) || null;
            used[i] = true; return;
        }
        if (/^\d+(首|次)?$/.test(cell)) { used[i] = true; return; }
    });
    const rest = cells.map((c, i) => used[i] ? '' : (c || '').trim()).filter(Boolean);
    if (rest.length === 1) {
        if (/——|主题|服装/.test(rest[0])) row.theme = rest[0]; else row.city = rest[0];
    } else if (rest.length >= 2) {
        const themeIdx = rest.findIndex(t => /——|主题|服装/.test(t));
        if (themeIdx >= 0) {
            row.theme = rest[themeIdx];
            rest.splice(themeIdx, 1);
        } else {
            row.theme = rest[0];
            rest.splice(0, 1);
        }
        row.city = rest[0] || '';
    }
    return row;
}

function parseShowImportRaw(text) {
    if (sheetImportMode === 'json') {
        let items;
        // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
        try { items = JSON.parse(text); } catch (e) { return { ok: false, error: 'JSON 解析失败：' + e.message, rows: [] }; }
        if (!Array.isArray(items)) return { ok: false, error: '应为 JSON 数组，如 [{"no":99,...}]', rows: [] };
        const rows = items.filter(it => it && typeof it === 'object').map(it => ({
            date: (it.date || '').trim(), theme: (it.theme || '').trim(), city: (it.city || '').trim(),
            venue: (it.venue || '').trim(), leg: (it.leg || '').trim(),
            legNote: (it.legNote || '').trim(),
            specialNote: (it.specialNote || '').trim(),
            encore0717: (it.encore0717 || '').trim(),
            stylist: (it.stylist || '').trim(),
            stageNote: (it.stageNote || '').trim(),
            outfits: (it.outfits && typeof it.outfits === 'object') ? it.outfits : null,
            weight: Number.isFinite(Number(it.weight)) ? Number(it.weight) : 1,
            hasWeight: it.weight != null && Number.isFinite(Number(it.weight)),
            cancelReason: (it.cancelReason || '').trim(), refNo: it.no != null ? Number(it.no) : null,
            index: Number.isFinite(Number(it.index)) ? Number(it.index) : null,
            title: (it.title || '').trim(), raw: JSON.stringify(it)
        }));
        return { ok: rows.length > 0, error: rows.length ? '' : '数组里没有可用对象', rows };
    }
    const rows = (text || '').split(/\n+/).map(l => l.trim()).filter(Boolean)
        .filter(l => !/^.*(日期|城市|时间).*(日期|城市|时间)/.test(l) || l.split(/\t+|\s{2,}/).length < 4)
        .map(parseShowSheetLine);
    return { ok: rows.length > 0, error: rows.length ? '' : '没有解析到任何行', rows };
}

function renderShowImportPreview() {
    const pv = document.getElementById('show-import-preview');
    if (!pv) return;
    const text = (document.getElementById('show-import-input') || {}).value || '';
    if (!text.trim()) { pv.classList.add('hidden'); sheetImportParsed = null; return; }
    const res = parseShowImportRaw(text);
    sheetImportParsed = res;
    pv.classList.remove('hidden');
    if (!res.ok) {
        pv.innerHTML = `<span class="text-[#8C3B42] font-bold">✕ ${escapeHtml(res.error)}</span>`;
        return;
    }
    const rows = res.rows;
    const sample = rows.slice(0, 5).map((r, i) => {
        const bits = [r.date, r.theme, r.city, r.venue, r.leg].filter(Boolean).join(' / ');
        return `<div class="truncate">#${i + 1} ${escapeHtml(bits || '(空行)')}${r.weight <= 0 ? ' <b class="text-[#8C3B42]">[未演:' + escapeHtml(r.cancelReason || '?') + ']</b>' : ''}</div>`;
    }).join('');
    pv.innerHTML = `<div class="font-bold text-sage-ink mb-1">解析到 ${rows.length} 行（未演 ${rows.filter(r => r.weight <= 0).length} 行），前 5 行预览：</div>${sample}${rows.length > 5 ? `<div class="text-sage-muted mt-1">…共 ${rows.length} 行</div>` : ''}`;
}

function sheetMakeShowFromRow(r) {
    const title = r.title || [r.city, r.date].filter(Boolean).join(' ') || r.raw.slice(0, 20) || '未命名场次';
    return {
        id: genId('sh'), title,
        date: r.date || '', city: r.city || '', venue: r.venue || '',
        theme: r.theme || '', leg: r.leg || '',
        weight: r.hasWeight ? r.weight : 1,
        cancelReason: r.cancelReason || ''
    };
}

function sheetMergeShowFields(sh, r) {
    ['date', 'city', 'venue', 'theme', 'leg', 'legNote', 'specialNote', 'encore0717', 'stylist', 'stageNote', 'cancelReason'].forEach(k => {
        if (r[k]) sh[k] = r[k];
    });
    if (r.outfits && typeof r.outfits === 'object') {
        sh.outfits = Object.assign({}, sh.outfits || {}, r.outfits);
    }
    if (r.title) sh.title = r.title;
    // 只在行里显式给了权重（JSON 带 weight / 粘贴行含退票）才动权重，避免把自定义权重重置回 1
    if (r.hasWeight && Number.isFinite(r.weight) && r.weight >= 0 && r.weight <= 1) sh.weight = r.weight;
}

// 导入匹配键：去除全部空白（含全角空格）
function normImportTitleForMatch(v) {
    return String(v || '').replace(/\s+/g, '');
}

// 提取城市站次核心名（去掉前缀 YYMMDD / YYYY-MM-DD 与括号备注，如 "260328广州5" -> "广州5"）
function extractStopCoreKey(v) {
    return String(v || '')
        .replace(/\s+/g, '')
        .replace(/^(\d{4}-\d{2}-\d{2}|\d{6})/, '')
        .replace(/（.*?）|\(.*?\)/g, '');
}

// 提取标题开头的日期前缀（YYMMDD 或 YYYY-MM-DD，如 "260808杭州" -> "260808"）
function extractTitleDatePrefix(v) {
    const m = String(v || '').replace(/\s+/g, '').match(/^(\d{4}-\d{2}-\d{2}|\d{6})/);
    return m ? m[1] : '';
}

// 核心名相同还需日期前缀一致或任一方无前缀，才视为同一场（避免 260808杭州 / 260809杭州 被误合并）
function isStopPrefixCompatible(titleA, titleB) {
    const pa = extractTitleDatePrefix(titleA);
    const pb = extractTitleDatePrefix(titleB);
    return pa === pb || !pa || !pb;
}

// 自动合并重复站次（如老库里的"广州5"与新追加的"260328广州5"）并按日期顺序重排
function repairDuplicateAndSortShows() {
    if (!Array.isArray(state.shows) || state.shows.length < 2) return false;
    let changed = false;
    const byCore = new Map();
    const keepList = [];

    state.shows.forEach(sh => {
        if (!sh || typeof sh !== 'object') return;
        const core = extractStopCoreKey(sh.title);
        const list = core ? (byCore.get(core) || []) : [];
        let target = null;
        if (list.length) {
            const sp = extractTitleDatePrefix(sh.title);
            target = (sp && list.find(t => extractTitleDatePrefix(t.title) === sp))
                || list.find(t => isStopPrefixCompatible(t.title, sh.title))
                || null;
        }
        if (target) {
            ['date', 'city', 'venue', 'theme', 'leg', 'legNote', 'specialNote', 'encore0717', 'stylist', 'stageNote', 'cancelReason'].forEach(k => {
                if (sh[k]) target[k] = sh[k];
            });
            if (sh.outfits && typeof sh.outfits === 'object') {
                target.outfits = Object.assign({}, target.outfits || {}, sh.outfits);
            }
            if (sh.title && sh.title.length >= (target.title || '').length) target.title = sh.title;
            if (sh.weight != null && sh.weight !== 1) target.weight = sh.weight;
            changed = true;
        } else {
            if (core) {
                list.push(sh);
                byCore.set(core, list);
            }
            keepList.push(sh);
        }
    });

    if (changed) state.shows = keepList;

    // 按有效 YYYY-MM-DD 日期升序校准（无日期条目保持原相对位置）
    const isIso = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '').trim());
    const beforeOrder = state.shows.map(s => s.id).join(',');
    state.shows.sort((a, b) => {
        const da = String((a && a.date) || '').trim();
        const db = String((b && b.date) || '').trim();
        if (isIso(da) && isIso(db) && da !== db) return da < db ? -1 : 1;
        return 0;
    });
    if (state.shows.map(s => s.id).join(',') !== beforeOrder) changed = true;
    return changed;
}

async function confirmShowImport() {
    if (!sheetImportParsed || !sheetImportParsed.ok) { showToast('先粘贴内容并确认解析预览', 'error'); return; }
    const rows = sheetImportParsed.rows;
    const append = document.getElementById('show-import-append-check').checked;
    let updCnt = 0, newCnt = 0, skippedCnt = 0;
    if (sheetImportMode === 'paste') {
        rows.forEach((r, i) => {
            if (append || i >= state.shows.length) { state.shows.push(sheetMakeShowFromRow(r)); newCnt += 1; }
            else { sheetMergeShowFields(state.shows[i], r); updCnt += 1; }
        });
    } else {
        rows.forEach(r => {
            const rTitleNorm = normImportTitleForMatch(r.title);
            const rCoreKey = extractStopCoreKey(r.title);
            const rDate = String(r.date || '').trim();
            let idx = -1;
            let blockedNew = false;

            // ① 提供了 date：按日期匹配；同日恰好 1 场才算命中，同日多场留待 title 判定，仍未命中则不误追加
            if (rDate) {
                const sameDayIdxs = [];
                state.shows.forEach((s, i) => {
                    if (String((s && s.date) || '').trim() === rDate) sameDayIdxs.push(i);
                });
                if (sameDayIdxs.length === 1) idx = sameDayIdxs[0];
                else if (sameDayIdxs.length > 1) blockedNew = true;
            }

            // ② 未提供 date 或按日期未命中：按去空白后的 title 或城市站次核心名（如"广州5"）匹配
            if (idx === -1 && rTitleNorm) {
                const sameTitleIdxs = [];
                state.shows.forEach((s, i) => {
                    const sTitle = normImportTitleForMatch(s && s.title);
                    const sCore = extractStopCoreKey(s && s.title);
                    if (sTitle === rTitleNorm || (rCoreKey && sCore === rCoreKey && isStopPrefixCompatible(r.title, s && s.title))) sameTitleIdxs.push(i);
                });
                if (sameTitleIdxs.length === 1) { idx = sameTitleIdxs[0]; blockedNew = false; }
                else if (sameTitleIdxs.length > 1) blockedNew = true;
            }

            // ③ 兼容：走表编号 no（refNo）→ ④ 行号 index
            if (idx === -1 && r.refNo != null) {
                idx = state.shows.findIndex((s, i) => Math.abs(getShowDisplayNo(i) - r.refNo) < 0.005);
            }
            if (idx === -1 && r.index != null && r.index >= 0 && r.index < state.shows.length) {
                idx = r.index;
            }

            if (append) {
                state.shows.push(sheetMakeShowFromRow(r)); newCnt += 1;
            } else if (idx !== -1) {
                const mergeRow = Object.assign({}, r);
                // 已有标题不被覆盖（仅原标题为空时由合并写入）
                if (String((state.shows[idx] && state.shows[idx].title) || '').trim()) mergeRow.title = '';
                sheetMergeShowFields(state.shows[idx], mergeRow); updCnt += 1;
            } else if (blockedNew) {
                skippedCnt += 1;
            } else {
                state.shows.push(sheetMakeShowFromRow(r)); newCnt += 1;
            }
        });
    }
    repairDuplicateAndSortShows();
    await saveState();
    closeShowImportModal();
    renderShowsSheet();
    renderShowsList();
    renderSetlistView();
    renderScheduleWorkspaceBoard();
    showToast(`导入完成：更新 ${updCnt} 场 · 新建 ${newCnt} 场${skippedCnt > 0 ? ` · 跳过 ${skippedCnt} 条（同日多场/同名多条无法唯一匹配，未追加）` : ''}${rows.some(r => r.weight <= 0) ? '（含未演场）' : ''}`, skippedCnt > 0 ? 'warning' : 'success');
}

// ---------------- 单场编辑弹窗 ----------------

let showEditIdx = -1;

function openShowEditModal(idx) {
    if (idx < 0 || idx >= state.shows.length) return;
    showEditIdx = idx;
    const sh = state.shows[idx];
    document.getElementById('show-edit-modal-title').textContent = `编辑场次 · ${showNoText(idx)}`;
    document.getElementById('show-edit-title').value = sh.title || '';
    document.getElementById('show-edit-date').value = sh.date || '';
    document.getElementById('show-edit-city').value = sh.city || '';
    document.getElementById('show-edit-venue').value = sh.venue || '';
    document.getElementById('show-edit-theme').value = sh.theme || '';
    document.getElementById('show-edit-leg').value = sh.leg || '';
    document.getElementById('show-edit-cancel-reason').value = sh.cancelReason || '';
    const wSel = document.getElementById('show-edit-weight');
    wSel.innerHTML = SHOW_WEIGHT_OPTS.map(o =>
        `<option value="${o.v}"${Number(getShowWeight(sh)) === o.v ? ' selected' : ''}>${o.label}</option>`
    ).join('');
    const modal = document.getElementById('show-edit-modal');
    if (modal) modal.classList.remove('hidden');
}

function closeShowEditModal() {
    const modal = document.getElementById('show-edit-modal');
    if (modal) modal.classList.add('hidden');
    showEditIdx = -1;
}

async function saveShowEditModal() {
    if (showEditIdx < 0) return;
    const sh = state.shows[showEditIdx];
    const val = id => ((document.getElementById(id) || {}).value || '').trim();
    const title = val('show-edit-title');
    if (title) sh.title = title;
    sh.date = val('show-edit-date');
    sh.city = val('show-edit-city');
    sh.venue = val('show-edit-venue');
    sh.theme = val('show-edit-theme');
    sh.leg = val('show-edit-leg');
    sh.cancelReason = val('show-edit-cancel-reason');
    const w = Number(document.getElementById('show-edit-weight').value);
    if (Number.isFinite(w) && w >= 0 && w <= 1) sh.weight = w;
    await saveState();
    closeShowEditModal();
    renderShowsList();
    renderShowsSheet();
    renderSetlistView();
    renderScheduleWorkspaceBoard();
    showToast('场次信息已保存', 'success');
}

function jumpToShowSetlist(showId) {
    state.selectedSetlistShowId = showId;
    switchMainTab('setlist');
}

async function batchImportShows() {
    const ta = document.getElementById('batch-shows-textarea');
    const lines = ta.value.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) { showToast('请输入场次', 'warning'); return; }
    let added = 0;
    lines.forEach(line => {
        const clean = line.replace(/^(\d+[\.\、\)\s-]+|[-•*]\s*)/, '').trim();
        if (clean && !state.shows.some(s => s.title === clean)) {
            state.shows.push({ id: genId('sh'), title: clean });
            added++;
        }
    });
    ta.value = '';
    await saveState();
    renderLibraryViews();
    showToast(added > 0 ? `成功添加 ${added} 个新场次` : '场次已存在', 'success');
}

async function moveShowItem(idx, delta) {
    const target = idx + delta;
    if (target < 0 || target >= state.shows.length) return;
    [state.shows[idx], state.shows[target]] = [state.shows[target], state.shows[idx]];
    await saveState();
    renderLibraryViews();
}

async function deleteShowItem(idx) {
    const removed = state.shows.splice(idx, 1)[0];
    if (removed) {
        delete state.showOverrides[removed.id];
        delete state.showSpecials[removed.id];
        delete state.showRequests[removed.id];
    }
    await saveState();
    renderLibraryViews();
}

function handleRuleTypeUiChange() {
    const type = document.getElementById('rule-type-select').value;
    const repBox = document.getElementById('rule-replacement-box');
    const targetLabel = document.getElementById('rule-target-label');
    if (type === 'replace') { repBox.classList.remove('hidden'); targetLabel.textContent = '原歌曲名'; }
    else if (type === 'add') { repBox.classList.add('hidden'); targetLabel.textContent = '批量新增歌名'; }
    else { repBox.classList.add('hidden'); targetLabel.textContent = '批量移除歌名'; }
}

async function addNewRule() {
    const type = document.getElementById('rule-type-select').value;
    const startShowIndex = parseInt(document.getElementById('rule-start-input').value, 10) || 1;
    const endRaw = document.getElementById('rule-end-input').value.trim();
    const endShowIndex = endRaw ? parseInt(endRaw, 10) : null;
    const targetSong = document.getElementById('rule-target-song').value.trim().replace(/^[《<【「]+|[》>】」]+$/g, '');
    const replacementSong = document.getElementById('rule-replacement-song').value.trim().replace(/^[《<【「]+|[》>】」]+$/g, '');

    if (!targetSong) { showToast('请填写歌曲名称', 'warning'); return; }
    if (type === 'replace' && !replacementSong) { showToast('请填写替换后的新歌名', 'warning'); return; }

    state.rules.push({
        id: genId('rule'),
        type,
        startShowIndex,
        endShowIndex,
        targetSong,
        replacementSong: type === 'replace' ? replacementSong : '',
        enabled: true
    });
    document.getElementById('rule-target-song').value = '';
    document.getElementById('rule-replacement-song').value = '';
    await saveState();
    renderLibraryViews();
    showToast('换歌规则已保存并生效！', 'success');
}

function renderRulesList() {
    renderCustomAliasChips();
    document.getElementById('lib-rules-count').textContent = state.rules.length;
    const listEl = document.getElementById('lib-rules-list');
    if (!state.rules.length) {
        listEl.innerHTML = `<div class="py-4 text-center text-[13px] text-sage-muted bg-sage-tint/60 rounded-xl">暂无批量换歌规则</div>`;
        return;
    }
    listEl.innerHTML = state.rules.map((r, idx) => {
        const rangeText = r.endShowIndex ? `第 ${r.startShowIndex} ~ ${r.endShowIndex} 场` : `从第 ${r.startShowIndex} 场起`;
        const desc = r.type === 'replace'
            ? `将 <strong>《${escapeHtml(r.targetSong)}》</strong> 替换为 <strong class="text-coral">《${escapeHtml(r.replacementSong)}》</strong>`
            : r.type === 'add'
                ? `批量新增 <strong class="text-forest">《${escapeHtml(r.targetSong)}》</strong>`
                : `批量移除 <strong class="line-through text-sage-muted">《${escapeHtml(r.targetSong)}》</strong>`;

        return `
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sage-tint/80 border border-sage-border">
                <div class="min-w-0">
                    <span class="inline-block px-2 py-0.2 rounded-full bg-forest text-white font-mono text-[11.5px] font-bold mr-1">${rangeText}</span>
                    <span class="text-[13px] text-sage-ink">${desc}</span>
                </div>
                <button onclick="deleteRuleItem(${idx})" class="p-1.5 rounded-full hover:bg-white text-sage-muted hover:text-coral shrink-0">
                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
            </div>
        `;
    }).join('');
}

async function deleteRuleItem(idx) {
    state.rules.splice(idx, 1);
    await saveState();
    renderLibraryViews();
    showToast('规则已删除', 'info');
}

function renderExcludedLibraryList() {
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    const filter = (document.getElementById('excluded-search-input')?.value || '').trim().toLowerCase();
    const listEl = document.getElementById('lib-excluded-list');
    const now = Date.now();

    const items = [];
    Object.entries(state.comboMeta).forEach(([key, raw]) => {
        const isSnoozed = Boolean(raw.snoozeUntil && raw.snoozeUntil > now);
        if (raw.status === 'full' || raw.status === 'insufficient' || isSnoozed) {
            const { showId, song } = parseComboKey(key);
            const showIdx = state.shows.findIndex(s => s.id === showId);
            const showTitle = showIdx !== -1 ? `${showNoText(showIdx)} · ${state.shows[showIdx].title}` : '历史场次';
            items.push({ key, showId, song, showTitle, status: raw.status, isSnoozed });
        }
    });

    document.getElementById('lib-excluded-count').textContent = items.length;
    const filtered = items.filter(it =>
        !filter || it.song.toLowerCase().includes(filter) || it.showTitle.toLowerCase().includes(filter)
    );

    if (filtered.length === 0) {
        listEl.innerHTML = `<div class="py-5 text-center text-[13px] text-sage-muted bg-sage-tint/60 rounded-xl">当前没有已排除或 2 天暂缓中的组合</div>`;
        return;
    }

    listEl.innerHTML = filtered.map(it => {
        let tagHtml = '';
        if (it.status === 'full') tagHtml = '<span class="px-1.5 py-0.2 rounded-full bg-emeraldok-soft text-emeraldok text-[11.5px] font-bold">已发整曲</span>';
        else if (it.status === 'insufficient') tagHtml = '<span class="px-1.5 py-0.2 rounded-full bg-rose-100 text-rose-700 text-[11.5px] font-bold">素材不足</span>';
        else if (it.isSnoozed) tagHtml = '<span class="px-1.5 py-0.2 rounded-full bg-amberwarm-soft text-amberwarm-dark text-[11.5px] font-bold">2天暂缓中</span>';

        return `
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sage-tint/70 border border-sage-border">
                <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                        <span class="text-[13px] font-extrabold text-sage-ink truncate">《${escapeHtml(it.song)}》</span>
                        ${tagHtml}
                    </div>
                    <p class="text-[11.5px] text-sage-muted truncate mt-0.5">${escapeHtml(it.showTitle)}</p>
                </div>
                <button onclick="restoreComboToPool('${escapeJs(it.showId)}', '${escapeJs(it.song)}')" class="px-2.5 py-1 rounded-full bg-white hover:bg-coral hover:text-white text-forest text-[13px] font-bold border border-sage-border shrink-0 transition">
                    放回池子
                </button>
            </div>
        `;
    }).join('');
}

async function restoreComboToPool(showId, song) {
    updateComboMeta(showId, song, { status: 'pending', snoozeUntil: null });
    await saveState();
    renderExcludedLibraryList();
    renderFocusBannerAndInventory();
    updateDrawMetrics();
    showToast(`已将《${song}》重新放回可抽池`, 'success');
}

window.addEventListener('DOMContentLoaded', initApp);
// =====================================================================
// 三类亮点整理：方案1改良弹窗选歌 + 错别字自动学习入库 + 待认领默认归入亮点日记
// =====================================================================
let parsedHighlightDrafts = [];
let activeDraftPickerIndex = -1;
let songPickerModalMode = 'draft'; // 'draft' | 'single'

function previewSmartVoiceMatch(explicitClick = false) {
    const showId = state.selectedNotesShowId;
    const inputEl = document.getElementById('voice-smart-raw-input');
    const boxEl = document.getElementById('voice-match-confirm-box');
    if (!inputEl || !boxEl) return;

    const raw = (inputEl.value || '').trim();
    if (!raw) {
        boxEl.classList.add('hidden');
        parsedHighlightDrafts = [];
        if (explicitClick) showToast('请先输入或语音转入内容', 'warning');
        return;
    }

    const songs = getEffectiveSetlistForShow(showId);
    const items = parseMultiSongHighlights(raw, songs).map((it, idx) => ({
        uid: `draft_${idx}_${Date.now().toString(36)}`,
        matchedSong: it.matchedSong || '',
        isMatched: Boolean(it.matchedSong),
        userCorrected: false,
        extractedNote: it.extractedNote,
        matchReason: it.matchReason,
        rawLine: it.rawLine
    }));

    parsedHighlightDrafts = items;
    renderMultiDraftConfirmBox(showId, songs);
}

function renderMultiDraftConfirmBox(showId, songs) {
    const boxEl = document.getElementById('voice-match-confirm-box');
    if (!boxEl) return;

    if (!parsedHighlightDrafts.length) {
        boxEl.classList.add('hidden');
        return;
    }

    const matchedCount = parsedHighlightDrafts.filter(d => d.isMatched).length;
    const unmatchedCount = parsedHighlightDrafts.length - matchedCount;
    boxEl.classList.remove('hidden');
    boxEl.className = 'rounded-xl p-3 border transition flex flex-col gap-2.5 bg-forest-mist/70 border-forest/30';

    const rowsHtml = parsedHighlightDrafts.map((d, idx) => {
        if (!d.isMatched) {
            const guesses = getHighConfidenceSongGuesses(d.rawLine, songs);
            const suspectSong = guesses[0] || '';
            const suspectHtml = suspectSong
                ? `<button type="button" onclick="activeDraftPickerIndex=${idx}; confirmDraftSongFromPicker('${escapeJs(suspectSong)}');" class="match-suspect-pill px-2.5 py-1 rounded-lg text-[12px]" title="点击按疑似曲目确认">疑似：${escapeHtml(suspectSong)}</button>`
                : `<span class="match-suspect-pill px-2.5 py-1 rounded-lg text-[12px]">暂无疑似</span>`;

            return `
                <div class="p-2.5 rounded-xl bg-white border border-sage-border/90 flex flex-col gap-1.5">
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                        <div class="flex items-center gap-1.5 min-w-0 flex-1 flex-wrap">
                            <span class="px-2 py-0.5 rounded-full bg-[#ECEFED] text-[#5A6B62] text-[11px] font-bold shrink-0">未认领歌名</span>
                            ${suspectHtml}
                            <button type="button" onclick="openDraftSongPickerModal(${idx})" class="px-2.5 py-1 rounded-lg bg-forest hover:bg-forest-light text-white text-[12px] font-extrabold inline-flex items-center gap-1 transition cursor-pointer">
                                <i data-lucide="search" class="w-3 h-3"></i>
                                <span>选歌</span>
                            </button>
                        </div>
                        <div class="flex items-center gap-1 shrink-0">
                            <button type="button" onclick="sendSingleUnmatchedToCasual(${idx})" class="px-2.5 py-1 rounded-lg bg-amberwarm text-white text-[12px] font-extrabold transition cursor-pointer">
                                原话进随笔
                            </button>
                            <button type="button" onclick="removeDraftItem(${idx})" title="丢弃" class="p-1 text-sage-muted hover:text-coral">
                                <i data-lucide="x" class="w-3.5 h-3.5"></i>
                            </button>
                        </div>
                    </div>
                    <input type="text" value="${escapeHtml(d.rawLine)}" oninput="parsedHighlightDrafts[${idx}].rawLine = this.value; parsedHighlightDrafts[${idx}].extractedNote = this.value;" class="notes-unified-input w-full bg-white border border-amberwarm/30 rounded-lg px-2.5 py-1 focus:outline-none">
                </div>
            `;
        }

        const songLabel = formatSongWithRequestTag(showId, d.matchedSong);
        return `
            <div class="p-2.5 rounded-xl bg-white border border-sage-border flex flex-col gap-1.5">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                    <div class="flex items-center gap-1.5 min-w-0 flex-1 flex-wrap">
                        <span class="px-2 py-0.5 rounded-full bg-forest text-white text-[11px] font-extrabold shrink-0">命中 · ${escapeHtml(d.matchReason || '已选定')}</span>
                        <span class="match-hit-pill px-2.5 py-1 rounded-lg text-[12.5px] truncate">
                            ${escapeHtml(songLabel)}
                        </span>
                        <button type="button" onclick="openDraftSongPickerModal(${idx})" class="px-2.5 py-1 rounded-lg bg-forest hover:bg-forest-light text-white text-[12px] font-extrabold inline-flex items-center gap-1 transition cursor-pointer">
                            <i data-lucide="search" class="w-3 h-3"></i>
                            <span>选歌</span>
                        </button>
                    </div>
                    <div class="flex items-center gap-1 shrink-0">
                        <button type="button" onclick="saveSingleDraftItem(${idx})" class="px-2.5 py-1 rounded-lg bg-coral hover:bg-coral-hover text-white text-[12px] font-extrabold transition cursor-pointer">
                            存本条
                        </button>
                        <button type="button" onclick="sendSingleUnmatchedToCasual(${idx})" title="作为未认领原话放进随笔" class="px-2.5 py-1 rounded-lg bg-amberwarm-soft text-amberwarm-dark text-[12px] font-bold transition cursor-pointer">
                            进随笔
                        </button>
                        <button type="button" onclick="removeDraftItem(${idx})" title="丢弃此条" class="p-1 text-sage-muted hover:text-coral">
                            <i data-lucide="x" class="w-3.5 h-3.5"></i>
                        </button>
                    </div>
                </div>
                <input type="text" id="draft-note-input-${idx}" value="${escapeHtml(d.extractedNote)}" oninput="parsedHighlightDrafts[${idx}].extractedNote = this.value" class="notes-unified-input w-full bg-sage-tint/70 border border-sage-border/80 rounded-lg px-2.5 py-1 focus:outline-none focus:bg-white focus:border-forest">
            </div>
        `;
    }).join('');

    boxEl.innerHTML = `
        <div class="flex items-center justify-between gap-2 flex-wrap">
            <span class="text-[12.5px] font-extrabold text-forest">
                共拆出 <strong>${parsedHighlightDrafts.length}</strong> 条（已匹配 ${matchedCount} 首${unmatchedCount > 0 ? ` · <span class="text-amberwarm-dark">未认领 ${unmatchedCount} 条</span>` : ''}）
            </span>
            <div class="flex items-center gap-1.5 flex-wrap">
                <button type="button" onclick="saveAllMatchedDrafts()" class="px-3.5 py-1.5 rounded-lg bg-coral hover:bg-coral-hover text-white text-[12.5px] font-extrabold shadow-2xs transition cursor-pointer">
                    一键处理全部（匹配存歌 · 未认领进随笔）
                </button>
                <button type="button" onclick="clearVoiceMatchDraft()" class="px-2.5 py-1.5 rounded-lg bg-white text-sage-muted hover:text-sage-ink border border-sage-border text-[12px] font-bold">
                    收起
                </button>
            </div>
        </div>
        <div class="flex flex-col gap-1.5">${rowsHtml}</div>
    `;

    lucide.createIcons();
}

function appendRawTextToCasualJotting(showId, rawSnippet) {
    const clean = String(rawSnippet || '').trim();
    if (!clean) return;
    const prev = (state.showCasualNotes[showId] || '').trim();
    const next = prev ? `${prev}；${clean}` : clean;
    state.showCasualNotes[showId] = next;

    if (state.selectedNotesShowId === showId) {
        const ta = document.getElementById('notes-casual-jotting-textarea');
        if (ta) ta.value = next;
    }
    if (state.selectedSetlistShowId === showId) {
        const cta = document.getElementById('setlist-casual-textarea');
        if (cta) cta.value = next;
    }
}

async function sendSingleUnmatchedToCasual(idx) {
    const draft = parsedHighlightDrafts[idx];
    if (!draft) return;
    const showId = state.selectedNotesShowId;
    const originalText = (draft.rawLine || draft.extractedNote || '').trim();
    if (originalText) {
        appendRawTextToCasualJotting(showId, originalText);
    }

    parsedHighlightDrafts.splice(idx, 1);
    cleanupVoiceInputIfEmpty(showId, draft.rawLine);
    await saveState();
    showToast('已将原话直接复制到「散场随笔」', 'success');
}

async function sendUnmatchedDraftsToCasualJotting() {
    const showId = state.selectedNotesShowId;
    const inp = document.getElementById('voice-smart-raw-input');
    if (parsedHighlightDrafts.length === 0 && inp && inp.value.trim()) {
        previewSmartVoiceMatch(false);
    }

    const unmatched = parsedHighlightDrafts.filter(d => !d.isMatched);
    if (unmatched.length === 0) {
        showToast('当前没有未匹配到歌名的原话', 'info');
        return;
    }

    unmatched.forEach(d => {
        appendRawTextToCasualJotting(showId, d.rawLine || d.extractedNote);
    });
    parsedHighlightDrafts = parsedHighlightDrafts.filter(d => d.isMatched);

    if (parsedHighlightDrafts.length === 0) {
        if (inp) { inp.value = ''; inp.style.height = '76px'; }
        const boxEl = document.getElementById('voice-match-confirm-box');
        if (boxEl) boxEl.classList.add('hidden');
    } else {
        if (inp) {
            const matchedLines = parsedHighlightDrafts.map(d => d.rawLine).join('\n');
            inp.value = matchedLines;
            autoResizeVoiceTextarea(inp);
        }
        renderMultiDraftConfirmBox(showId, getEffectiveSetlistForShow(showId));
    }

    await saveState();
    showToast(`已将 ${unmatched.length} 条未认领原话复制到「散场随笔」`, 'success');
}

function cleanupVoiceInputIfEmpty(showId, removedRawLine) {
    const inp = document.getElementById('voice-smart-raw-input');
    if (parsedHighlightDrafts.length === 0) {
        if (inp) {
            inp.value = '';
            inp.style.height = '76px';
        }
        const boxEl = document.getElementById('voice-match-confirm-box');
        if (boxEl) boxEl.classList.add('hidden');
    } else {
        if (inp && removedRawLine) {
            const remainLines = inp.value.split(/\r?\n/).filter(l => l.trim() !== removedRawLine.trim());
            inp.value = remainLines.join('\n');
            autoResizeVoiceTextarea(inp);
        }
        renderMultiDraftConfirmBox(showId, getEffectiveSetlistForShow(showId));
    }
}

// =====================================================================
// 弹窗选歌 + 标题下方直接输入框（输亮点后点歌名一步完成）
// =====================================================================
function openDraftSongPickerModal(idx) {
    const draft = parsedHighlightDrafts[idx];
    if (!draft) return;
    songPickerModalMode = 'draft';
    activeDraftPickerIndex = idx;

    const showId = state.selectedNotesShowId;
    const songs = getEffectiveSetlistForShow(showId);
    const guesses = getHighConfidenceSongGuesses(draft.rawLine, songs);
    renderSongPickerModalContent(guesses, draft.extractedNote || '');
}

function openSingleSongPickerModal() {
    songPickerModalMode = 'single';
    activeDraftPickerIndex = -1;

    const showId = state.selectedNotesShowId;
    const songs = getEffectiveSetlistForShow(showId);
    const guesses = getHighConfidenceSongGuesses('', songs);
    renderSongPickerModalContent(guesses, '');
}

function renderSongPickerModalContent(guesses, initialNote = '') {
    const pillsContainer = document.getElementById('draft-picker-guess-pills');
    if (pillsContainer) {
        pillsContainer.innerHTML = guesses.map(g => `
            <button type="button" onclick="confirmDraftSongFromPicker('${escapeJs(g)}')" class="px-3 py-1 rounded-full bg-forest-mist hover:bg-forest text-forest hover:text-white border border-forest/25 text-[12.5px] font-extrabold transition cursor-pointer">
                《${escapeHtml(g)}》
            </button>
        `).join('');
    }

    const directInp = document.getElementById('draft-picker-direct-note-input');
    if (directInp) directInp.value = initialNote || '';

    const searchInp = document.getElementById('draft-picker-search-input');
    if (searchInp) searchInp.value = '';

    renderDraftPickerFilteredList();
    document.getElementById('draft-song-picker-modal').classList.remove('hidden');
    lucide.createIcons();
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    setTimeout(() => { if (directInp) directInp.focus(); }, 40);
}

function handlePickerDirectInput() {
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    const directVal = (document.getElementById('draft-picker-direct-note-input')?.value || '').trim();
    const searchInp = document.getElementById('draft-picker-search-input');
    if (searchInp && !searchInp.value.trim()) {
        const showId = state.selectedNotesShowId;
        const songs = getEffectiveSetlistForShow(showId);
        const guesses = getHighConfidenceSongGuesses(directVal, songs);
        const pillsContainer = document.getElementById('draft-picker-guess-pills');
        if (pillsContainer) {
            pillsContainer.innerHTML = guesses.map(g => `
                <button type="button" onclick="confirmDraftSongFromPicker('${escapeJs(g)}')" class="px-3 py-1 rounded-full bg-forest-mist hover:bg-forest text-forest hover:text-white border border-forest/25 text-[12.5px] font-extrabold transition cursor-pointer">
                    《${escapeHtml(g)}》
                </button>
            `).join('');
        }
    }
}

function closeDraftSongPickerModal() {
    document.getElementById('draft-song-picker-modal').classList.add('hidden');
    activeDraftPickerIndex = -1;
}

function renderDraftPickerFilteredList() {
    const showId = state.selectedNotesShowId;
    const songs = getEffectiveSetlistForShow(showId);
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    const kw = (document.getElementById('draft-picker-search-input')?.value || '').trim().toLowerCase();
    const listEl = document.getElementById('draft-picker-results-list');
    if (!listEl) return;

    const aliasMatchedSongs = new Set();
    if (kw) {
        const mergedAliases = getMergedSongAliases();
        Object.entries(mergedAliases).forEach(([alias, canonical]) => {
            if (alias.toLowerCase().includes(kw)) {
                const found = songs.find(s => s === canonical || normalizeSongForMatch(s).includes(normalizeSongForMatch(canonical)));
                if (found) aliasMatchedSongs.add(found);
            }
        });
    }

    const matched = kw
        ? songs.filter(s =>
            aliasMatchedSongs.has(s) ||
            s.toLowerCase().includes(kw) ||
            formatSongWithRequestTag(showId, s).toLowerCase().includes(kw)
        )
        : songs;

    if (matched.length === 0) {
        listEl.innerHTML = `<div class="py-4 text-center text-[12.5px] text-sage-muted">没有包含「${escapeHtml(kw)}」的歌名</div>`;
        return;
    }

    listEl.innerHTML = matched.map(s => `
        <button type="button" onclick="confirmDraftSongFromPicker('${escapeJs(s)}')" class="w-full px-3.5 py-2 text-left bg-white hover:bg-forest-mist text-sage-ink hover:text-forest text-[13px] font-extrabold flex items-center justify-between transition cursor-pointer">
            <span>${escapeHtml(formatSongWithRequestTag(showId, s))}</span>
            <span class="text-[11px] text-sage-muted font-semibold">${aliasMatchedSongs.has(s) ? '映射匹配' : (kw ? '匹配' : '本场曲目')}</span>
        </button>
    `).join('');
}

function pickFirstFilteredDraftSong() {
    const showId = state.selectedNotesShowId;
    const songs = getEffectiveSetlistForShow(showId);
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    const kw = (document.getElementById('draft-picker-search-input')?.value || '').trim().toLowerCase();
    const matched = kw ? songs.filter(s => s.toLowerCase().includes(kw)) : songs;
    if (matched.length > 0) {
        confirmDraftSongFromPicker(matched[0]);
    }
}

async function confirmDraftSongFromPicker(selectedSong) {
    const mode = songPickerModalMode;
    const idx = activeDraftPickerIndex;
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    const directNote = (document.getElementById('draft-picker-direct-note-input')?.value || '').trim();
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    const isPri = Boolean(document.getElementById('draft-picker-priority-check')?.checked);
    closeDraftSongPickerModal();

    if (mode === 'single') {
        const showId = state.selectedNotesShowId;
        state.selectedNotesSong = selectedSong;
        if (directNote) {
            const prevMeta = getComboMeta(showId, selectedSong);
            const merged = prevMeta.highlight && !prevMeta.highlight.includes(directNote)
                ? `${prevMeta.highlight}；${directNote}`
                : directNote;
            updateComboMeta(showId, selectedSong, { highlight: merged, isPriority: isPri || prevMeta.isPriority });
            syncTaskHighlightSnapshots(showId, selectedSong, merged);
            await saveState();
            renderNotesSavedHighlightsList();
            updateDrawMetrics();
            showToast(`已记录《${selectedSong}》：${directNote}`, 'success');
        } else {
            loadSelectedNotesSongEditor();
            expandSingleSongEditor();
        }
        return;
    }

    if (idx < 0 || !parsedHighlightDrafts[idx]) return;

    const draft = parsedHighlightDrafts[idx];
    const showId = state.selectedNotesShowId;
    const songs = getEffectiveSetlistForShow(showId);

    const wrongToken = extractWrongTriggerToken(draft.rawLine, selectedSong);
    let learnedMsg = '';

    if (wrongToken && wrongToken.length >= 1) {
        // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
        if (!state.customSongAliases || typeof state.customSongAliases !== 'object') {
            state.customSongAliases = {};
        }
        if (state.customSongAliases[wrongToken] !== selectedSong) {
            state.customSongAliases[wrongToken] = selectedSong;
            if (Array.isArray(state.disabledBuiltinAliases)) {
                state.disabledBuiltinAliases = state.disabledBuiltinAliases.filter(k => k !== wrongToken);
            }
            learnedMsg = `（已自动记住错字「${wrongToken}」→《${selectedSong}》）`;
            await saveState();
            renderCustomAliasChips();
        }
    }

    const reParsed = parseMultiSongHighlights(draft.rawLine, songs);
    const matchedHit = reParsed.find(x => x.matchedSong === selectedSong);

    draft.matchedSong = selectedSong;
    draft.isMatched = true;
    draft.userCorrected = true;
    draft.matchReason = wrongToken ? `已记住「${wrongToken}」` : '手动选定';
    if (directNote) {
        draft.extractedNote = directNote;
    } else if (matchedHit && matchedHit.extractedNote) {
        draft.extractedNote = matchedHit.extractedNote;
    }

    renderMultiDraftConfirmBox(showId, songs);
    if (learnedMsg) {
        showToast(`已选定《${selectedSong}》${learnedMsg}`, 'success');
    }
}

function removeDraftItem(idx) {
    const removed = parsedHighlightDrafts.splice(idx, 1)[0];
    const showId = state.selectedNotesShowId;
    cleanupVoiceInputIfEmpty(showId, removed ? removed.rawLine : '');
}

function applyDraftToStateObject(showId, draft) {
    const song = draft.matchedSong;
    if (!song) return;
    const note = (draft.extractedNote || '').trim();
    const prevMeta = getComboMeta(showId, song);
    const merged = prevMeta.highlight && note && !prevMeta.highlight.includes(note)
        ? `${prevMeta.highlight}；${note}`
        : (note || prevMeta.highlight);
    updateComboMeta(showId, song, { highlight: merged });
    syncTaskHighlightSnapshots(showId, song, merged);
}

async function saveSingleDraftItem(idx) {
    const draft = parsedHighlightDrafts[idx];
    if (!draft) return;
    const showId = state.selectedNotesShowId;
    applyDraftToStateObject(showId, draft);
    const savedSong = draft.matchedSong;
    parsedHighlightDrafts.splice(idx, 1);

    cleanupVoiceInputIfEmpty(showId, draft.rawLine);
    await saveState();
    renderNotesSavedHighlightsList();
    renderSingleSongAliasChips();
    updateDrawMetrics();
    showToast(`已保存《${savedSong}》亮点`, 'success');
}

async function saveAllMatchedDrafts() {
    if (!parsedHighlightDrafts.length) return;
    const showId = state.selectedNotesShowId;
    let savedSongsCount = 0;
    let casualCount = 0;

    parsedHighlightDrafts.forEach(d => {
        if (d.isMatched && d.matchedSong) {
            applyDraftToStateObject(showId, d);
            savedSongsCount++;
        } else {
            appendRawTextToCasualJotting(showId, d.rawLine || d.extractedNote);
            casualCount++;
        }
    });

    parsedHighlightDrafts = [];
    const ta = document.getElementById('voice-smart-raw-input');
    if (ta) {
        ta.value = '';
        ta.style.height = '76px';
    }
    const boxEl = document.getElementById('voice-match-confirm-box');
    if (boxEl) boxEl.classList.add('hidden');

    await saveState();
    renderNotesSavedHighlightsList();
    updateDrawMetrics();
    showToast(`已完成：${savedSongsCount} 首写入亮点，${casualCount} 条原话进随笔`, 'success');
}

function clearVoiceMatchDraft() {
    parsedHighlightDrafts = [];
    const boxEl = document.getElementById('voice-match-confirm-box');
    if (boxEl) boxEl.classList.add('hidden');
}

function renderPendingUnclaimedList() {}
async function flushPendingHighlightsToDiary() {}

// =====================================================================
// 自适应高度与单曲 / 特殊词映射管理（歌名-词1 词2）
// =====================================================================
function autoResizeVoiceTextarea(el) {
    if (!el) return;
    el.style.height = 'auto';
    const capped = Math.min(el.scrollHeight, 260);
    el.style.height = Math.max(76, capped) + 'px';
}

function handleVoiceHighlightTextareaInput() {
    const el = document.getElementById('voice-smart-raw-input');
    autoResizeVoiceTextarea(el);
    previewSmartVoiceMatch();
}

function getAliasesGroupedBySong() {
    const merged = getMergedSongAliases();
    const groups = {};
    Object.entries(merged).forEach(([trig, song]) => {
        if (!groups[song]) groups[song] = [];
        if (!groups[song].includes(trig)) groups[song].push(trig);
    });
    return groups;
}

function renderSingleSongAliasChips() {
    const container = document.getElementById('single-song-alias-chips');
    const song = state.selectedNotesSong;
    if (!container || !song) return;

    const groups = getAliasesGroupedBySong();
    const words = groups[song] || [];
    if (words.length === 0) {
        container.innerHTML = `<span class="text-[11.5px] text-sage-muted">当前《${escapeHtml(song)}》暂无绑定常用字/错别字</span>`;
        return;
    }

    const wordsHtml = words.map(w => `
        <span class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-white border border-forest/20 text-forest text-[12px] font-bold">
            <span>${escapeHtml(w)}</span>
            <button type="button" onclick="deleteSongAliasMapping('${escapeJs(w)}')" title="删除「${escapeHtml(w)}」" class="text-sage-muted hover:text-coral ml-0.5 font-extrabold cursor-pointer">×</button>
        </span>
    `).join(' ');

    container.innerHTML = `
        <span class="text-[12px] font-extrabold text-forest">${escapeHtml(song)}-</span>
        ${wordsHtml}
    `;
}

async function addAliasForSelectedNotesSong() {
    const song = state.selectedNotesSong;
    const inp = document.getElementById('single-song-alias-input');
    if (!song || !inp) return;

    const raw = (inp.value || '').trim();
    if (!raw) {
        showToast('请输入要绑定的常用字或错别字', 'warning');
        return;
    }

    const tokens = raw.split(/[\s,，、;；]+/).map(t => t.replace(/^[《<【「]+|[》>】」]+$/g, '').trim()).filter(Boolean);
    if (!tokens.length) return;

    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (!state.customSongAliases || typeof state.customSongAliases !== 'object') {
        state.customSongAliases = {};
    }
    tokens.forEach(t => {
        state.customSongAliases[t] = song;
        if (Array.isArray(state.disabledBuiltinAliases)) {
            state.disabledBuiltinAliases = state.disabledBuiltinAliases.filter(k => k !== t);
        }
    });

    inp.value = '';
    await saveState();
    renderSingleSongAliasChips();
    renderCustomAliasChips();
    showToast(`已为《${song}》绑定：${tokens.join(' ')}`, 'success');
}

async function addCustomSongAliasMapping() {
    const trigEl = document.getElementById('alias-trigger-input');
    const songEl = document.getElementById('alias-target-song-input');
    if (!trigEl || !songEl) return;

    const rawTrig = (trigEl.value || '').trim();
    const targetSong = (songEl.value || '').trim().replace(/^[《<【「]+|[》>】」]+$/g, '');
    if (!rawTrig || !targetSong) {
        showToast('请同时填写常用字/错别字和归属歌名', 'warning');
        return;
    }

    const tokens = rawTrig.split(/[\s,，、;；]+/).map(t => t.replace(/^[《<【「]+|[》>】」]+$/g, '').trim()).filter(Boolean);
    // [FIX-KEEP] 历史边界/兼容修复逻辑，严禁删除
    if (!state.customSongAliases || typeof state.customSongAliases !== 'object') {
        state.customSongAliases = {};
    }
    tokens.forEach(t => {
        state.customSongAliases[t] = targetSong;
        if (Array.isArray(state.disabledBuiltinAliases)) {
            state.disabledBuiltinAliases = state.disabledBuiltinAliases.filter(k => k !== t);
        }
    });
    trigEl.value = '';
    songEl.value = '';

    await saveState();
    renderSingleSongAliasChips();
    renderCustomAliasChips();
    showToast(`已添加：${targetSong}-${tokens.join(' ')}`, 'success');
}

async function deleteSongAliasMapping(trigger) {
    let removed = false;
    if (state.customSongAliases && state.customSongAliases[trigger]) {
        delete state.customSongAliases[trigger];
        removed = true;
    }
    if (SONG_ALIAS_DICTIONARY[trigger]) {
        if (!Array.isArray(state.disabledBuiltinAliases)) state.disabledBuiltinAliases = [];
        if (!state.disabledBuiltinAliases.includes(trigger)) {
            state.disabledBuiltinAliases.push(trigger);
        }
        removed = true;
    }
    if (!removed) return;
    await saveState();
    renderSingleSongAliasChips();
    renderCustomAliasChips();
    showToast(`已删除映射词「${trigger}」`, 'info');
}

function renderCustomAliasChips() {
    const container = document.getElementById('custom-alias-list');
    if (!container) return;

    const knownSongs = new Set(state.baseSongs || []);
    (state.shows || []).forEach(sh => {
        getEffectiveSetlistForShow(sh.id).forEach(s => knownSongs.add(s));
    });

    const groups = getAliasesGroupedBySong();
    const specialEntries = Object.entries(groups).filter(([song]) => !knownSongs.has(song));

    if (specialEntries.length === 0) {
        container.innerHTML = `<span class="text-[12px] text-sage-muted">当前所有映射均已归属到对应歌曲（可在「当日记录 → 单曲亮点」卡片中查看与管理）</span>`;
        return;
    }

    container.innerHTML = specialEntries.map(([song, words]) => {
        const wordsHtml = words.map(w => `
            <span class="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-white border border-sage-border text-sage-ink text-[12px] font-bold">
                <span>${escapeHtml(w)}</span>
                <button type="button" onclick="deleteSongAliasMapping('${escapeJs(w)}')" title="删除「${escapeHtml(w)}」" class="text-sage-muted hover:text-coral ml-0.5 font-extrabold cursor-pointer">×</button>
            </span>
        `).join(' ');

        return `
            <div class="inline-flex items-center flex-wrap gap-1.5 px-2.5 py-1.5 rounded-xl bg-forest-mist/75 border border-forest/20 text-[12.5px]">
                <span class="font-extrabold text-forest">${escapeHtml(song)}-</span>
                ${wordsHtml}
            </div>
        `;
    }).join('');
}
// =====================================================================
// 发布统计模块：片段(clip)与完整(full)分开统计 · 六档时间窗 · 三视图标签切换
// =====================================================================
let statsDimension = 'clip'; // 'clip' | 'full'
let statsViewStyle = 'rank'; // 'rank' | 'bars' | 'buckets'
let statsWindowKey = 'all';  // '7d' | '14d' | '1m' | '3m' | '1y' | 'all'

const STATS_WINDOW_TEXT = {
    '7d': '近7天',
    '14d': '近14天',
    '1m': '近1个月',
    '3m': '3个月',
    '1y': '一年',
    'all': '全部'
};

function getStatsCutoffDateStr(winKey) {
    const today = getTodayStr();
    if (winKey === 'all') return '';
    if (winKey === '7d') return addDaysToDateStr(today, -6);
    if (winKey === '14d') return addDaysToDateStr(today, -13);
    if (winKey === '1m') return addDaysToDateStr(today, -29);
    if (winKey === '3m') return addDaysToDateStr(today, -89);
    if (winKey === '1y') return addDaysToDateStr(today, -364);
    return addDaysToDateStr(today, -13);
}

function setStatsDimension(dim) {
    statsDimension = dim === 'full' ? 'full' : 'clip';
    document.querySelectorAll('.stats-dim-btn').forEach(btn => {
        const active = btn.dataset.statsdim === statsDimension;
        if (active) {
            btn.className = statsDimension === 'full'
                ? 'stats-dim-btn px-3 py-1 rounded-lg text-[12px] font-extrabold bg-emeraldok text-white transition cursor-pointer'
                : 'stats-dim-btn px-3 py-1 rounded-lg text-[12px] font-extrabold bg-sky-600 text-white transition cursor-pointer';
        } else {
            btn.className = 'stats-dim-btn px-3 py-1 rounded-lg text-[12px] font-bold text-sage-muted hover:text-sage-ink transition cursor-pointer';
        }
    });
    renderPublishStatsView();
}

function setStatsViewStyle(styleKey) {
    statsViewStyle = ['rank', 'bars', 'buckets'].includes(styleKey) ? styleKey : 'rank';
    document.querySelectorAll('.stats-view-tab').forEach(btn => {
        const active = btn.dataset.statsview === statsViewStyle;
        btn.className = active
            ? 'stats-view-tab px-2.5 py-1 rounded-lg text-[12px] font-extrabold bg-forest text-white transition cursor-pointer'
            : 'stats-view-tab px-2.5 py-1 rounded-lg text-[12px] font-bold text-sage-muted hover:text-sage-ink transition cursor-pointer';
    });
    renderPublishStatsView();
}

function setStatsWindow(winKey) {
    statsWindowKey = STATS_WINDOW_TEXT[winKey] ? winKey : '14d';
    document.querySelectorAll('.stats-win-btn').forEach(btn => {
        const active = btn.dataset.statswin === statsWindowKey;
        btn.className = active
            ? 'stats-win-btn px-2.5 py-0.5 rounded-full text-[11.5px] font-extrabold bg-forest-mist text-forest border border-forest/25 transition cursor-pointer'
            : 'stats-win-btn px-2.5 py-0.5 rounded-full text-[11.5px] font-bold bg-sage-tint text-sage-muted hover:text-sage-ink transition cursor-pointer';
    });
    renderPublishStatsView();
}

function computeSeparatedSongStats(dim, winKey) {
    const cutoff = getStatsCutoffDateStr(winKey);
    const allSongsSet = new Set(state.baseSongs || []);
    (state.shows || []).forEach(sh => {
        getEffectiveSetlistForShow(sh.id).forEach(s => allSongsSet.add(s));
    });
    Object.keys(state.comboMeta || {}).forEach(k => {
        const parsed = parseComboKey(k);
        if (parsed.song) allSongsSet.add(parsed.song);
    });

    const statsMap = new Map();
    allSongsSet.forEach(song => {
        statsMap.set(song, { song, count: 0, lastDate: '' });
    });

    const countedComboKeys = new Set();

    Object.keys(state.schedules || {}).forEach(dateStr => {
        if (cutoff && dateStr < cutoff) return;
        const list = state.schedules[dateStr] || [];
        list.forEach(item => {
            if (!item || !item.song) return;
            const meta = getComboMeta(item.showId, item.song);
            // 口径必须和时间轴 / 月历一致：状态里是已发布就用状态，
            // 否则看补录写入的 logType，两者都没有才落回状态。
            // （原来写 meta.status || item.logType，而 getComboMeta 永远返回 'pending'，
            //   logType 那段是死分支，只写了补录的记录会被漏算）
            const effectiveType = (meta.status === 'full' || meta.status === 'clip')
                ? meta.status
                : ((item.logType === 'full' || item.logType === 'clip') ? item.logType : meta.status);
            if (effectiveType !== dim) return;

            countedComboKeys.add(makeComboKey(item.showId, item.song));
            if (!statsMap.has(item.song)) {
                statsMap.set(item.song, { song: item.song, count: 0, lastDate: '' });
            }
            const entry = statsMap.get(item.song);
            entry.count += 1;
            if (!entry.lastDate || dateStr > entry.lastDate) {
                entry.lastDate = dateStr;
            }
        });
    });

    // 若 comboMeta 里已有 clip/full 状态但尚未在 schedules 中计入，补计 1 次，避免漏算
    // 但 comboMeta 没有日期字段：只要不是「全部」窗口就一律不补计，
    // 否则两百天前的状态记录会被塞进「近 7 天」
    Object.entries(state.comboMeta || {}).forEach(([k, meta]) => {
        if (cutoff) return;
        if (!meta || meta.status !== dim) return;
        if (countedComboKeys.has(k)) return;
        const { song } = parseComboKey(k);
        if (!song) return;
        if (!statsMap.has(song)) {
            statsMap.set(song, { song, count: 0, lastDate: '' });
        }
        const entry = statsMap.get(song);
        entry.count += 1;
    });

    return Array.from(statsMap.values());
}

function renderPublishStatsView() {
    const container = document.getElementById('stats-render-container');
    if (!container) return;

    const dimLabel = statsDimension === 'full' ? '完整统计' : '片段统计';
    const winLabel = STATS_WINDOW_TEXT[statsWindowKey] || '近14天';
    const viewLabel = statsViewStyle === 'rank' ? '双栏排行' : (statsViewStyle === 'bars' ? '细条对比' : '冷热分桶');

    const headingEl = document.getElementById('stats-panel-heading');
    if (headingEl) headingEl.textContent = `${dimLabel} · ${viewLabel}（${winLabel}）`;

    const subEl = document.getElementById('stats-panel-sub');
    if (subEl) {
        const dimText = `仅统计「${statsDimension === 'full' ? '完整' : '片段'}」维度`;
        // 非「全部」窗口时补计被关掉，数字会比全量小，这里把原因写在副标题里
        subEl.textContent = statsWindowKey === 'all' ? dimText : `${dimText} · 无排期日期的记录未计入`;
    }

    const rows = computeSeparatedSongStats(statsDimension, statsWindowKey);
    if (!rows.length) {
        container.innerHTML = `<div class="py-6 text-center text-[13px] text-sage-muted">暂无曲目统计数据</div>`;
        return;
    }

    if (statsViewStyle === 'rank') {
        const most = rows.slice().sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate)).slice(0, 6);
        const least = rows.slice().sort((a, b) => a.count - b.count || a.song.localeCompare(b.song)).slice(0, 6);

        container.innerHTML = `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div class="rounded-xl p-3 bg-sage-tint/65 border border-sage-border flex flex-col gap-2">
                    <div class="flex items-center justify-between text-[12.5px] font-extrabold text-forest">
                        <span>${dimLabel} · 发得最多</span>
                        <span class="font-mono text-[11px] text-sage-muted">${winLabel}</span>
                    </div>
                    ${most.map((it, idx) => `
                        <div class="px-2.5 py-1.5 rounded-lg bg-white border border-sage-border/80 flex items-center justify-between gap-2 text-[12.5px]">
                            <div class="flex items-center gap-1.5 min-w-0">
                                <span class="w-5 h-5 rounded bg-forest-mist text-forest font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0">${idx + 1}</span>
                                <span class="font-bold text-sage-ink truncate">《${escapeHtml(it.song)}》</span>
                            </div>
                            <div class="flex items-center gap-1.5 shrink-0 font-mono text-[11.5px]">
                                <span class="text-sage-muted">${it.lastDate ? it.lastDate.slice(5) : '未发'}</span>
                                <span class="px-2 py-0.5 rounded-full bg-forest-mist text-forest font-extrabold">${it.count}次</span>
                            </div>
                        </div>
                    `).join('')}
                </div>

                <div class="rounded-xl p-3 bg-sage-tint/65 border border-sage-border flex flex-col gap-2">
                    <div class="flex items-center justify-between text-[12.5px] font-extrabold text-sage-ink">
                        <span>${dimLabel} · 发得最少</span>
                        <span class="font-mono text-[11px] text-sage-muted">${winLabel}</span>
                    </div>
                    ${least.map((it, idx) => `
                        <div class="px-2.5 py-1.5 rounded-lg bg-white border border-sage-border/80 flex items-center justify-between gap-2 text-[12.5px]">
                            <div class="flex items-center gap-1.5 min-w-0">
                                <span class="w-5 h-5 rounded bg-sage-tint text-sage-muted font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0">${idx + 1}</span>
                                <span class="font-bold text-sage-ink truncate">《${escapeHtml(it.song)}》</span>
                            </div>
                            <div class="flex items-center gap-1.5 shrink-0 font-mono text-[11.5px]">
                                <span class="text-sage-muted">${it.lastDate ? it.lastDate.slice(5) : '未发'}</span>
                                <span class="px-2 py-0.5 rounded-full bg-sage-tint text-sage-muted font-bold">${it.count}次</span>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
        return;
    }

    if (statsViewStyle === 'bars') {
        const sorted = rows.slice().sort((a, b) => b.count - a.count || a.song.localeCompare(b.song));
        const maxCnt = Math.max(1, ...sorted.map(x => x.count));
        const barColor = statsDimension === 'full' ? 'bg-emeraldok' : 'bg-sky-600';

        container.innerHTML = sorted.slice(0, 16).map(it => {
            const pct = it.count === 0 ? 4 : Math.max(10, Math.round((it.count / maxCnt) * 100));
            return `
                <div class="px-3 py-2 rounded-xl bg-sage-tint/55 border border-sage-border/80 flex flex-col gap-1.5">
                    <div class="flex items-center justify-between gap-2 text-[12.5px]">
                        <span class="font-extrabold text-sage-ink truncate">《${escapeHtml(it.song)}》</span>
                        <span class="font-mono text-[11.5px] text-sage-muted shrink-0">${it.count} 次 · ${it.lastDate ? '最近 ' + it.lastDate.slice(5) : '未发'}</span>
                    </div>
                    <div class="w-full h-1.5 rounded-full bg-white overflow-hidden">
                        <div class="h-full rounded-full ${it.count > 0 ? barColor : 'bg-sage-border'}" style="width:${pct}%"></div>
                    </div>
                </div>
            `;
        }).join('');
        return;
    }

    // buckets
    const hot = rows.filter(x => x.count >= 2).sort((a, b) => b.count - a.count);
    const once = rows.filter(x => x.count === 1);
    const zero = rows.filter(x => x.count === 0);

    const renderBucketCard = (title, list, badgeCls) => `
        <div class="rounded-xl p-3 bg-sage-tint/55 border border-sage-border/80 flex flex-col gap-2">
            <div class="flex items-center justify-between text-[12.5px] font-extrabold text-sage-ink">
                <span>${title}</span>
                <span class="font-mono text-[11.5px] text-sage-muted">${list.length} 首</span>
            </div>
            <div class="flex flex-wrap gap-1.5">
                ${list.length
                    ? list.map(x => `<span class="px-2.5 py-1 rounded-full bg-white border border-sage-border text-[12px] font-bold text-sage-ink inline-flex items-center gap-1">《${escapeHtml(x.song)}》<span class="font-mono text-[11px] ${badgeCls}">${x.count}次</span></span>`).join('')
                    : `<span class="text-[12px] text-sage-muted">当前范围暂无此档曲目</span>`
                }
            </div>
        </div>
    `;

    container.innerHTML =
        renderBucketCard(`${dimLabel} · 高频（≥2次）`, hot, 'text-forest font-extrabold') +
        renderBucketCard(`${dimLabel} · 发过1次`, once, 'text-sage-muted font-bold') +
        renderBucketCard(`${dimLabel} · 尚未发布（0次）`, zero, 'text-sage-muted');
}

// =====================================================================
// 全屏看板排期工作台（第1阶段：三档歌单池 + 14天日程/整月日历格 + 点选快排）
// =====================================================================
let kbState = {
    showId: '',
    filter: 'unfull',       // 'unfull'(未发整曲) | 'unclip'(未发片段) | 'highlight'(亮点未发)
    targetMode: 'schedule', // 'schedule'(未来14天) | 'month'(整月日历格)
    selectedSong: '',
    searchKw: '',
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth()
};

function handleKanbanSearchInput(val) {
    kbState.searchKw = String(val || '').trim().toLowerCase();
    // 若输入内容精确匹配到某场次关键词，同步过滤顶部场次下拉并刷新歌单池
    if (kbState.searchKw) {
        const hitShow = (state.shows || []).find((sh, idx) =>
            `${showNoText(idx)} ${sh.title} ${sh.city || ''}`.toLowerCase().includes(kbState.searchKw)
        );
        const songHit = getEffectiveSetlistForShow(kbState.showId).some(s => s.toLowerCase().includes(kbState.searchKw));
        if (hitShow && !songHit && hitShow.id !== kbState.showId) {
            kbState.showId = hitShow.id;
            const sel = document.getElementById('kb-show-select');
            if (sel) sel.value = hitShow.id;
        }
    }
    renderKanbanPool();
}

function openKanbanModal() {
    const scopeShows = getActiveScopeShows();
    if (!kbState.showId || !state.shows.some(s => s.id === kbState.showId)) {
        kbState.showId = scopeShows.length > 0
            ? scopeShows[scopeShows.length - 1].id
            : (state.shows[state.shows.length - 1]?.id || '');
    }
    kbState.selectedSong = '';
    kbState.searchKw = '';
    const kbInp = document.getElementById('kb-pool-search-input');
    if (kbInp) kbInp.value = '';
    const now = new Date();
    kbState.calYear = now.getFullYear();
    kbState.calMonth = now.getMonth();

    const modal = document.getElementById('kanban-board-modal');
    if (modal) modal.classList.remove('hidden');
    bindKanbanDragEvents();
    renderKanbanAll();
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

function closeKanbanModal() {
    const modal = document.getElementById('kanban-board-modal');
    if (modal) modal.classList.add('hidden');
    kbState.selectedSong = '';
}

function handleKanbanShowChange(showId) {
    kbState.showId = showId;
    kbState.selectedSong = '';
    renderKanbanAll();
}

function setKanbanFilter(filterKey) {
    kbState.filter = ['unfull', 'unclip', 'highlight'].includes(filterKey) ? filterKey : 'unfull';
    kbState.selectedSong = '';
    document.querySelectorAll('.kb-filter-btn').forEach(btn => {
        const active = btn.dataset.kbfilter === kbState.filter;
        btn.className = active
            ? 'kb-filter-btn px-2.5 py-1 rounded-lg text-[12px] font-extrabold bg-forest text-white transition cursor-pointer'
            : 'kb-filter-btn px-2.5 py-1 rounded-lg text-[12px] font-bold text-sage-muted hover:text-sage-ink transition cursor-pointer';
    });
    renderKanbanPool();
    renderKanbanTarget();
}

function setKanbanTargetMode(mode) {
    kbState.targetMode = mode === 'month' ? 'month' : 'schedule';
    document.querySelectorAll('.kb-target-btn').forEach(btn => {
        const active = btn.dataset.kbtarget === kbState.targetMode;
        btn.className = active
            ? 'kb-target-btn px-3 py-1 rounded-lg text-[12px] font-extrabold bg-forest text-white transition cursor-pointer'
            : 'kb-target-btn px-3 py-1 rounded-lg text-[12px] font-bold text-sage-muted hover:text-sage-ink transition cursor-pointer';
    });
    const nav = document.getElementById('kb-month-nav');
    if (nav) nav.classList.toggle('hidden', kbState.targetMode !== 'month');
    renderKanbanTarget();
}

function shiftKanbanMonth(delta) {
    kbState.calMonth += delta;
    if (kbState.calMonth < 0) { kbState.calMonth = 11; kbState.calYear--; }
    else if (kbState.calMonth > 11) { kbState.calMonth = 0; kbState.calYear++; }
    renderKanbanTarget();
}

function toggleKanbanSongPick(songName) {
    kbState.selectedSong = (kbState.selectedSong === songName) ? '' : songName;
    renderKanbanPool();
    renderKanbanTarget();
}

function renderKanbanAll() {
    const sel = document.getElementById('kb-show-select');
    if (sel && state.shows.length) {
        sel.innerHTML = state.shows.map((sh, idx) =>
            `<option value="${sh.id}">${showNoText(idx)} · ${escapeHtml(sh.title)}</option>`
        ).join('');
        sel.value = kbState.showId;
    }
    setKanbanFilter(kbState.filter);
    setKanbanTargetMode(kbState.targetMode);
}

function buildKanbanSongCardHtml(song) {
    const m = getComboMeta(kbState.showId, song);
    const isSpecial = isShowSpecialSong(kbState.showId, song);
    const reqInfo = isSpecial ? null : getShowRequestInfo(kbState.showId, song);
    const isPicked = kbState.selectedSong === song;
    const schEntry = findAnyScheduledEntry(kbState.showId, song);

    let cls = 'kb-song-pill';
    if (isSpecial) cls += ' is-special';
    else if (reqInfo) cls += ' is-request';
    else if (m.status === 'clip') cls += ' is-clip';
    else if (m.isPriority) cls += ' is-star-regular';
    if (isPicked) cls += ' is-selected';

    const prefix = isSpecial
        ? '<span class="px-1.5 py-0.2 rounded-full bg-[#A87C2A] text-white text-[10px] leading-tight shrink-0">限</span>'
        : (reqInfo ? `<span class="px-1.5 py-0.2 rounded-full bg-[#2F5273] text-white text-[10px] leading-tight shrink-0">点${reqInfo.order}</span>` : '');
    const star = m.isPriority ? '<span class="text-coral text-[11.5px] shrink-0">★</span>' : '';
    const dateTag = schEntry ? `<span class="text-[10px] font-mono text-forest bg-white/95 px-1.5 rounded-full border border-sage-border shrink-0">${schEntry.date.slice(5)}</span>` : '';

    return `
        <button type="button" data-kb-song="${escapeHtml(song)}" title="${escapeHtml(song)}${schEntry ? ' · 已排 ' + schEntry.date : ''}" onclick="toggleKanbanSongPick('${escapeJs(song)}')" class="${cls}">
            ${prefix}
            <span class="truncate min-w-0">${escapeHtml(song)}</span>
            ${star}
            ${dateTag}
        </button>
    `;
}

function renderKanbanPool() {
    const poolEl = document.getElementById('kb-songs-pool');
    const countEl = document.getElementById('kb-pool-count');
    const hintEl = document.getElementById('kb-selected-hint');
    if (!poolEl || !kbState.showId) return;

    const kw = (kbState.searchKw || '').trim().toLowerCase();
    const matchFilter = song => {
        const m = getComboMeta(kbState.showId, song);
        if (m.status === 'full' || m.status === 'insufficient') return false;
        if (kw) {
            const hl = (m.highlight || '').toLowerCase();
            if (!song.toLowerCase().includes(kw) && !hl.includes(kw)) return false;
        }
        if (kbState.filter === 'unclip') return m.status === 'pending';
        if (kbState.filter === 'highlight') return m.isPriority || Boolean((m.highlight || '').trim());
        return true; // 'unfull': pending + clip
    };

    const grouped = getGroupedSetlistForShow(kbState.showId);
    const spList = grouped.specials.filter(matchFilter);
    const reqList = grouped.requests.map(r => r.song).filter(matchFilter);
    const regList = grouped.regular.filter(matchFilter);
    const totalCount = spList.length + reqList.length + regList.length;

    if (countEl) countEl.textContent = `${totalCount} 首`;
    if (hintEl) {
        hintEl.textContent = kbState.selectedSong
            ? `已选《${kbState.selectedSong}》，点日程即可排入`
            : '点选歌曲后，点击日程日期即可排入';
        hintEl.className = kbState.selectedSong
            ? 'text-[11.5px] font-extrabold text-coral truncate'
            : 'text-[11.5px] font-bold text-sage-muted truncate';
    }

    if (totalCount === 0) {
        poolEl.innerHTML = `<div class="w-full py-5 text-center text-[12.5px] text-sage-muted">当前筛选下没有待排曲目</div>`;
        return;
    }

    const sections = [];
    const topPriorityList = [...spList, ...reqList];
    if (topPriorityList.length > 0) {
        sections.push(`
            <div class="flex flex-col gap-1.5">
                <div class="kb-group-label">单场限定 · 点歌（${topPriorityList.length}）</div>
                <div class="kb-song-grid">${topPriorityList.map(buildKanbanSongCardHtml).join('')}</div>
            </div>
        `);
    }
    if (regList.length > 0) {
        sections.push(`
            <div class="flex flex-col gap-1.5">
                <div class="kb-group-label">常规歌单（${regList.length}）</div>
                <div class="kb-song-grid">${regList.map(buildKanbanSongCardHtml).join('')}</div>
            </div>
        `);
    }
    poolEl.innerHTML = sections.join('');
}

function renderKanbanTarget() {
    const container = document.getElementById('kb-target-container');
    if (!container) return;
    const readyCls = kbState.selectedSong ? ' is-ready' : '';

    if (kbState.targetMode === 'schedule') {
        const todayStr = getTodayStr();
        const cards = [];
        for (let i = 0; i < 14; i++) {
            const dStr = addDaysToDateStr(todayStr, i);
            const list = sortSchedTasks(state.schedules[dStr] || []);
            const isToday = dStr === todayStr;
            const isEmpty = list.length === 0;
            const rel = getRelativeDateLabel(dStr);
            const wk = getWeekdayLabel(dStr);

            if (isEmpty && !isToday) {
                cards.push(`
                    <div data-kb-date="${dStr}" onclick="handleKanbanDateTap('${dStr}')" class="kb-drop-card is-empty-day${readyCls}">
                        <div class="flex items-center gap-1.5 min-w-0">
                            <span class="sched-date-pill is-empty">${dStr.slice(5)}</span>
                            <span class="text-[12.5px] font-bold text-sage-muted">${wk}</span>
                            ${rel !== dStr.slice(5) ? `<span class="text-[11.5px] font-bold text-forest">${rel}</span>` : ''}
                        </div>
                        <span class="text-[11.5px] font-semibold text-sage-muted/75 shrink-0">${kbState.selectedSong ? '+ 排入这天' : '空档'}</span>
                    </div>
                `);
                continue;
            }

            const tasksHtml = list.length === 0
                ? `<div class="text-[12px] text-sage-muted/80 py-0.5">${kbState.selectedSong ? '拖入或点此排入今天' : '今天暂无排期'}</div>`
                : `<div class="flex flex-wrap gap-1.5">${list.map(t =>
                    `<button type="button" onclick="event.stopPropagation()" data-kb-sched-task="${escapeHtml(t.id)}" data-kb-sched-date="${dStr}" title="按住拖回左侧歌单池可撤销排期，拖到其他日期可改期" class="kb-sched-chip px-2.5 py-1 rounded-full text-[12px] font-extrabold text-sage-ink max-w-full"><span class="text-sage-muted text-[10px] shrink-0">⋮⋮</span><span class="truncate">${escapeHtml(t.showTitle.replace(/^\d{4}-\d{2}-\d{2}\s*/, ''))} · 《${escapeHtml(t.song)}》</span></button>`
                ).join('')}</div>`;

            cards.push(`
                <div data-kb-date="${dStr}" onclick="handleKanbanDateTap('${dStr}')" class="kb-drop-card${isToday ? ' is-today-card' : ''}${readyCls}">
                    <div class="flex items-center justify-between gap-1.5">
                        <div class="flex items-center gap-1.5 min-w-0">
                            <span class="sched-date-pill ${isToday ? 'is-today' : 'is-active'}">${dStr.slice(5)}</span>
                            <span class="text-[12.5px] font-bold text-sage-ink">${wk}</span>
                            ${rel !== dStr.slice(5) ? `<span class="text-[11.5px] font-bold text-forest">${rel}</span>` : ''}
                        </div>
                        <span class="text-[11.5px] font-mono font-bold text-sage-muted shrink-0">${list.length} 首</span>
                    </div>
                    ${tasksHtml}
                </div>
            `);
        }
        container.innerHTML = `<div class="kb-schedule-grid">${cards.join('')}</div>`;
        return;
    }

    // 整月日历格模式：自适应撑满整个右侧区域
    const y = kbState.calYear;
    const m = kbState.calMonth;
    const titleEl = document.getElementById('kb-month-title');
    if (titleEl) titleEl.textContent = `${y}年${String(m + 1).padStart(2, '0')}月`;

    let startWeekday = new Date(y, m, 1).getDay() - 1;
    if (startWeekday < 0) startWeekday = 6;
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const todayStr = getTodayStr();

    let cells = '<div class="kb-month-wrap">';
    cells += '<div class="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-sage-muted mb-1 shrink-0"><div>一</div><div>二</div><div>三</div><div>四</div><div>五</div><div class="text-forest">六</div><div class="text-coral">日</div></div>';
    cells += '<div class="kb-month-days-grid">';
    for (let i = 0; i < startWeekday; i++) {
        cells += `<div class="rounded-xl bg-sage-tint/35"></div>`;
    }
    for (let d = 1; d <= daysInMonth; d++) {
        const dStr = formatDateParts(y, m, d);
        const logs = state.schedules[dStr] || [];
        const isToday = dStr === todayStr;
        const tags = logs.slice(0, 3).map(it =>
            `<button type="button" onclick="event.stopPropagation()" data-kb-sched-task="${escapeHtml(it.id)}" data-kb-sched-date="${dStr}" title="按住拖回左侧歌单池可撤销排期，拖到其他日期可改期" class="kb-sched-chip w-full justify-start px-1.5 py-[1px] rounded-full bg-forest-mist text-forest text-[10.5px] font-extrabold leading-tight"><span class="truncate">${escapeHtml(it.song)}</span></button>`
        ).join('') + (logs.length > 3 ? `<span class="text-[9.5px] font-mono text-sage-muted">+${logs.length - 3}</span>` : '');

        cells += `
            <div data-kb-date="${dStr}" onclick="handleKanbanDateTap('${dStr}')" class="kb-cal-cell${readyCls} ${isToday ? 'ring-1 ring-coral bg-[#FFF9F7]' : ''}">
                <span class="text-[11.5px] font-mono font-extrabold ${isToday ? 'text-coral' : 'text-sage-ink'}">${d}</span>
                ${tags}
            </div>
        `;
    }
    cells += '</div></div>';
    container.innerHTML = cells;
}

async function handleKanbanDateTap(dateStr) {
    if (!kbState.selectedSong || !kbState.showId || !dateStr) return;
    const song = kbState.selectedSong;
    const res = writeScheduleEntryToDate(kbState.showId, song, dateStr, 'pending');

    if (res.blocked) {
        showToast(`《${song}》已排在 ${scheduleShortDate(res.atDate)}（未过期）`, 'warning');
        return;
    }

    kbState.selectedSong = '';
    await saveState();
    renderKanbanPool();
    renderKanbanTarget();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    updateDrawMetrics();
    showToast(res.moved ? `《${song}》已从过期日期挪至 ${scheduleShortDate(dateStr)}` : `《${song}》已排入 ${scheduleShortDate(dateStr)}`, 'success');
}

// =====================================================================
// 全屏看板排期工作台（双向互拖引擎：零延迟即拖即起 + 拖回左侧歌单池撤销归位）
// =====================================================================
let kbDragCtx = null;
let kbDragPressTimer = null;
let kbPendingDrag = null;
let kbDragBound = false;
let kbSuppressClickUntil = 0;
let kbTouchBlocker = null;

function bindKanbanDragEvents() {
    if (kbDragBound) return;
    kbDragBound = true;
    const modal = document.getElementById('kanban-board-modal');
    if (!modal) return;

    modal.addEventListener('click', e => {
        if (Date.now() < kbSuppressClickUntil) { e.stopPropagation(); e.preventDefault(); }
    }, true);

    modal.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const poolPill = e.target.closest ? e.target.closest('[data-kb-song]') : null;
        const schedChip = !poolPill && e.target.closest ? e.target.closest('[data-kb-sched-task]') : null;
        if (!poolPill && !schedChip) return;

        if (e.pointerType === 'mouse') e.preventDefault();
        e.stopPropagation();
        cleanupKanbanDrag(false);

        const mode = poolPill ? 'assign' : 'revoke';
        const el = poolPill || schedChip;
        kbPendingDrag = { mode, el, x: e.clientX, y: e.clientY, pointerType: e.pointerType };

        if (e.pointerType !== 'mouse') {
            kbDragPressTimer = setTimeout(() => {
                kbDragPressTimer = null;
                if (kbPendingDrag) {
                    const p = kbPendingDrag;
                    kbPendingDrag = null;
                    startKanbanDrag(p.mode, p.el, p.x, p.y);
                }
            }, 110);
        }
    });

    document.addEventListener('pointermove', e => {
        if (kbPendingDrag && !kbDragCtx) {
            const dx = e.clientX - kbPendingDrag.x;
            const dy = e.clientY - kbPendingDrag.y;
            if (kbPendingDrag.pointerType === 'mouse') {
                if (Math.hypot(dx, dy) > 4) {
                    const p = kbPendingDrag;
                    kbPendingDrag = null;
                    startKanbanDrag(p.mode, p.el, e.clientX, e.clientY);
                }
            } else {
                if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.2) {
                    if (kbDragPressTimer) { clearTimeout(kbDragPressTimer); kbDragPressTimer = null; }
                    kbPendingDrag = null;
                    return;
                }
                if (Math.abs(dx) > 7 && Math.abs(dx) >= Math.abs(dy)) {
                    if (kbDragPressTimer) { clearTimeout(kbDragPressTimer); kbDragPressTimer = null; }
                    const p = kbPendingDrag;
                    kbPendingDrag = null;
                    startKanbanDrag(p.mode, p.el, e.clientX, e.clientY);
                }
            }
        }
        if (!kbDragCtx) return;
        e.preventDefault();
        moveKanbanDragGhost(e.clientX, e.clientY);
    }, { passive: false });

    document.addEventListener('pointerup', async () => {
        if (kbDragPressTimer) { clearTimeout(kbDragPressTimer); kbDragPressTimer = null; }
        kbPendingDrag = null;
        if (!kbDragCtx) return;

        const ctx = kbDragCtx;
        cleanupKanbanDrag(true);

        if (ctx.mode === 'assign' && ctx.song && ctx.targetDate) {
            kbState.selectedSong = ctx.song;
            await handleKanbanDateTap(ctx.targetDate);
        } else if (ctx.mode === 'revoke' && ctx.taskId && ctx.fromDate) {
            if (ctx.overPool) {
                await revokeKanbanScheduledTask(ctx.fromDate, ctx.taskId);
            } else if (ctx.targetDate && ctx.targetDate !== ctx.fromDate) {
                const ok = await moveScheduleTaskToDate(ctx.fromDate, ctx.taskId, ctx.targetDate);
                if (ok) { renderKanbanPool(); renderKanbanTarget(); }
            }
        }
    });

    document.addEventListener('pointercancel', () => cleanupKanbanDrag(false));
    modal.addEventListener('contextmenu', e => {
        if (e.target.closest && (e.target.closest('[data-kb-song]') || e.target.closest('[data-kb-sched-task]'))) e.preventDefault();
    });
}

function startKanbanDrag(mode, el, x, y) {
    const rect = el.getBoundingClientRect();
    const ghostEl = el.cloneNode(true);
    ghostEl.classList.add('kb-drag-ghost');
    ghostEl.removeAttribute('data-kb-song');
    ghostEl.removeAttribute('data-kb-sched-task');
    ghostEl.style.width = `${Math.min(rect.width, 220)}px`;
    ghostEl.style.left = `${rect.left}px`;
    ghostEl.style.top = `${rect.top}px`;
    document.body.appendChild(ghostEl);

    el.classList.add('is-dragging');
    try { if (navigator.vibrate) navigator.vibrate(10); } catch (err) {}

    kbTouchBlocker = ev => { if (kbDragCtx) ev.preventDefault(); };
    document.addEventListener('touchmove', kbTouchBlocker, { passive: false });

    kbDragCtx = {
        mode,
        song: mode === 'assign' ? (el.dataset.kbSong || '') : '',
        taskId: mode === 'revoke' ? (el.dataset.kbSchedTask || '') : '',
        fromDate: mode === 'revoke' ? (el.dataset.kbSchedDate || '') : '',
        pillEl: el,
        ghostEl,
        targetDate: '',
        overPool: false,
        offsetX: Math.min(x - rect.left, 110),
        offsetY: y - rect.top
    };
}

function moveKanbanDragGhost(x, y) {
    if (!kbDragCtx) return;
    kbDragCtx.ghostEl.style.left = `${x - kbDragCtx.offsetX}px`;
    kbDragCtx.ghostEl.style.top = `${y - kbDragCtx.offsetY}px`;

    const hitEl = document.elementFromPoint(x, y);
    const poolZone = hitEl && hitEl.closest ? hitEl.closest('[data-kb-pool-zone]') : null;
    const dropCell = hitEl && hitEl.closest ? hitEl.closest('[data-kb-date]') : null;
    const nextDate = dropCell ? (dropCell.dataset.kbDate || '') : '';
    const nextOverPool = kbDragCtx.mode === 'revoke' && Boolean(poolZone);

    if (nextOverPool !== kbDragCtx.overPool) {
        kbDragCtx.overPool = nextOverPool;
        document.querySelectorAll('.kb-pool-revoke-hover').forEach(el => el.classList.remove('kb-pool-revoke-hover'));
        if (nextOverPool && poolZone) poolZone.classList.add('kb-pool-revoke-hover');
    }

    const effectiveDate = nextOverPool ? '' : nextDate;
    if (effectiveDate !== kbDragCtx.targetDate) {
        kbDragCtx.targetDate = effectiveDate;
        document.querySelectorAll('.kb-drop-hover').forEach(el => el.classList.remove('kb-drop-hover'));
        if (effectiveDate && dropCell) dropCell.classList.add('kb-drop-hover');
    }
}

async function revokeKanbanScheduledTask(fromDate, taskId) {
    const arr = state.schedules[fromDate];
    if (!Array.isArray(arr)) return;
    const task = arr.find(t => t.id === taskId);
    if (!task) return;

    removeScheduleTaskFromDate(fromDate, taskId);
    setSongScheduledDate(task.showId, task.song, '');

    await saveState();
    renderKanbanPool();
    renderKanbanTarget();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    renderSetlistView();
    updateDrawMetrics();
    showToast(`已撤销《${task.song}》${scheduleShortDate(fromDate)} 排期，已归位`, 'info');
}

function cleanupKanbanDrag(wasDragged) {
    if (kbDragPressTimer) { clearTimeout(kbDragPressTimer); kbDragPressTimer = null; }
    kbPendingDrag = null;
    if (kbTouchBlocker) { document.removeEventListener('touchmove', kbTouchBlocker); kbTouchBlocker = null; }
    if (kbDragCtx) {
        if (kbDragCtx.ghostEl && kbDragCtx.ghostEl.parentNode) kbDragCtx.ghostEl.remove();
        if (kbDragCtx.pillEl) kbDragCtx.pillEl.classList.remove('is-dragging');
        kbDragCtx = null;
    }
    document.querySelectorAll('.kb-drop-hover').forEach(el => el.classList.remove('kb-drop-hover'));
    document.querySelectorAll('.kb-pool-revoke-hover').forEach(el => el.classList.remove('kb-pool-revoke-hover'));
    if (wasDragged) kbSuppressClickUntil = Date.now() + 450;
}
