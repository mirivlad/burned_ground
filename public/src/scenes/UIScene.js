/**
 * UIScene — экраны: вход, комната (лобби со слотами), игра, пауза между раундами.
 */

const DIFF_LABELS = { easy: 'ЛЕГКО', medium: 'СРЕДНЕ', hard: 'СЛОЖНО' };

class UIScene extends Phaser.Scene {
  constructor() {
    super({ key: 'UIScene' });

    this.players = {};
    this.roomState = null;
    this.inventory = { baby_missile: Infinity };
    this.items = {};
    this.shield = 0;
    this.activeWeaponId = 'baby_missile';
    this.money = 500;
    this.currentPlayerId = null;
    this.isMyTurn = false;
    this.selectedColorIdx = 0;
    this.round = 0;
    this.maxRounds = 5;
    this.timerInterval = null;
    this.interroundInterval = null;
    this.shopInterval = null;
    this.shop = { open: false, closesAt: 0, round: 0, playerId: null };
    this.remoteInventories = {};
    this.sharedModal = null;
    this.inventoryViewPlayerId = null;
    this.inventoryReadOnly = false;
    this.shopViewPlayerId = null;
    this.shopReadOnly = false;
    this.aimSyncTimer = null;
  }

  create() {
    window.inputHandler = new window.InputHandler(this);

    this.setupUIElements();
    this.setupNetworkListeners();
    this.setupEventHandlers();
    this.initAccount();
    this.loadGameVersion();

    this.showEntryScreen();
    this.renderColorPicker();
  }

  // ============================================
  // АККАУНТ
  // ============================================

  async initAccount() {
    const me = await window.network.fetchMe();
    if (me) this.showProfile(me.user, me.stats, me.matches);
  }

  async loadGameVersion() {
    if (!this.entryVersion) return;
    try {
      const res = await fetch('/api/version');
      if (!res.ok) throw new Error('version unavailable');
      const data = await res.json();
      this.entryVersion.textContent = `Версия: ${data.version}`;
    } catch {
      this.entryVersion.textContent = 'Версия: недоступна';
    }
  }

  showProfile(user, stats, matches) {
    if (!this.profileLine) return;

    const s = stats || { matches: 0, wins: 0, kills: 0, earned: 0, winRate: 0, elo: 1000, rankedGames: 0 };
    this.profileLine.classList.remove('hidden');
    this.profileLine.innerHTML =
      `<b>${escapeHtml(user.username)}</b> · <span class="stat elo">${s.elo ?? 1000} ELO</span>` +
      (s.rankedGames ? ` (рейтинговых ${s.rankedGames})` : ' (нет рейтинговых матчей)') +
      ` · матчей <span class="stat">${s.matches}</span>` +
      ` · побед <span class="stat">${s.wins}</span> (${s.winRate}%)` +
      ` · убийств <span class="stat">${s.kills}</span> · заработано <span class="stat">$${s.earned}</span>`;

    this.renderHistory(matches);

    this.btnLogout?.classList.remove('hidden');
    document.getElementById('btn-login')?.classList.add('hidden');
    document.getElementById('btn-register')?.classList.add('hidden');

    // Авторизованный играет под именем аккаунта — сервер все равно
    // подставит его, поэтому поле фиксируем, чтобы не вводить в заблуждение
    if (this.entryName) {
      this.entryName.value = user.username;
      this.entryName.disabled = true;
      this.entryName.title = 'Позывной берется из аккаунта';
    }
  }

  /**
   * Последние матчи: место, состав и изменение рейтинга.
   */
  renderHistory(matches) {
    if (!this.profileHistory) return;

    if (!matches || matches.length === 0) {
      this.profileHistory.classList.add('hidden');
      this.profileHistory.innerHTML = '';
      return;
    }

    this.profileHistory.classList.remove('hidden');
    this.profileHistory.innerHTML =
      '<div class="lobby-label">// ПОСЛЕДНИЕ МАТЧИ:</div>' +
      matches.map(m => {
        const delta = m.eloDelta === null || m.eloDelta === undefined
          ? '<span class="history-unranked">без рейтинга</span>'
          : `<span class="${m.eloDelta >= 0 ? 'history-up' : 'history-down'}">${m.eloDelta >= 0 ? '+' : ''}${m.eloDelta} ELO</span>`;

        const myName = window.network.account?.username;
        const rivals = (m.composition || [])
          .filter(c => c.name !== myName)
          .map(c => escapeHtml(c.name) + (c.isBot ? ' [бот]' : (c.isGuest ? ' [гость]' : '')))
          .join(', ') || 'соперники не записаны';

        return `
          <div class="history-row">
            <span class="history-place">${m.place || '-'} место</span>
            <span class="history-kills">убийств ${m.kills}</span>
            <span class="history-rounds">раундов ${m.roundsWon}</span>
            ${delta}
            <div class="history-rivals">${rivals}</div>
          </div>
        `;
      }).join('');
  }

  async showLeaderboard() {
    if (!this.leaderboardModal) return;
    this.leaderboardModal.classList.add('visible');
    this.leaderboardList.innerHTML = '<div class="leader-row">загрузка...</div>';

    try {
      const leaders = await window.network.fetchLeaderboard(50);
      this.leaderboardList.innerHTML = leaders.length === 0
        ? '<div class="leader-row">Рейтинговых матчей еще не было</div>'
        : leaders.map(l => `
            <div class="leader-row ${l.username === window.network.account?.username ? 'leader-me' : ''}">
              <span class="leader-rank">${l.rank}</span>
              <span class="leader-name">${escapeHtml(l.username)}</span>
              <span class="leader-elo">${l.elo}</span>
              <span class="leader-extra">пик ${l.peakElo} · матчей ${l.rankedGames} · побед ${l.wins}</span>
            </div>
          `).join('');
    } catch (e) {
      this.leaderboardList.innerHTML = `<div class="leader-row">Ошибка: ${escapeHtml(e.message)}</div>`;
    }
  }

  closeLeaderboard() {
    this.leaderboardModal?.classList.remove('visible');
  }

  hideProfile() {
    this.profileLine?.classList.add('hidden');
    this.profileHistory?.classList.add('hidden');
    this.btnLogout?.classList.add('hidden');
    document.getElementById('btn-login')?.classList.remove('hidden');
    document.getElementById('btn-register')?.classList.remove('hidden');

    if (this.entryName) {
      this.entryName.disabled = false;
      this.entryName.title = '';
    }
  }

  setupAccountHandlers() {
    const doLogin = async (register) => {
      const username = this.authUsername?.value.trim();
      const password = this.authPassword?.value;
      if (!username || !password) return;

      try {
        const d = register
          ? await window.network.register(username, password)
          : await window.network.login(username, password);
        this.authPassword.value = '';
        const me = await window.network.fetchMe();
        this.showProfile(d.user, me ? me.stats : null, me ? me.matches : null);
        window.sound?.coin();
        this.showMessage(register ? 'Аккаунт создан' : `С возвращением, ${d.user.username}!`);
      } catch (e) {
        window.sound?.click();
        this.showMessage(e.message);
      }
    };

    document.getElementById('btn-login')?.addEventListener('click', () => doLogin(false));
    document.getElementById('btn-register')?.addEventListener('click', () => doLogin(true));

    this.authPassword?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doLogin(false);
    });
    this.authUsername?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.authPassword?.focus();
    });

    this.btnLogout?.addEventListener('click', async () => {
      await window.network.logout();
      this.hideProfile();
      this.showMessage('Вы вышли из аккаунта');
    });

    document.getElementById('btn-leaderboard')?.addEventListener('click', () => this.showLeaderboard());
    document.getElementById('btn-close-leaderboard')?.addEventListener('click', () => this.closeLeaderboard());
    this.leaderboardModal?.addEventListener('click', (e) => {
      if (e.target === this.leaderboardModal) this.closeLeaderboard();
    });
  }

  setupUIElements() {
    // Вход
    this.entryScreen = document.getElementById('entry-screen');
    this.entryBox = document.getElementById('entry-box');
    this.entryName = document.getElementById('entry-name');
    this.entryCode = document.getElementById('entry-code');
    this.entryColors = document.getElementById('entry-colors');
    this.entryReconnect = document.getElementById('entry-reconnect');
    this.entryError = document.getElementById('entry-error');
    this.entryVersion = document.getElementById('entry-version');

    // Аккаунт
    this.authUsername = document.getElementById('auth-username');
    this.authPassword = document.getElementById('auth-password');
    this.profileLine = document.getElementById('profile-line');
    this.profileHistory = document.getElementById('profile-history');
    this.btnLogout = document.getElementById('btn-logout');
    this.leaderboardModal = document.getElementById('leaderboard-modal');
    this.leaderboardList = document.getElementById('leaderboard-list');

    // Список комнат
    this.roomsModal = document.getElementById('rooms-modal');
    this.roomsList = document.getElementById('rooms-list');

    // Комната
    this.roomScreen = document.getElementById('room-screen');
    this.roomSettingsView = document.getElementById('room-settings-view');
    this.roomSettingsForm = document.getElementById('room-settings-form');
    this.entryRoomPassword = document.getElementById('entry-room-password');
    this.roomCodeEl = document.getElementById('room-code');
    this.roomPhaseLabel = document.getElementById('room-phase-label');
    this.roomSlotsEl = document.getElementById('room-slots');
    this.roomStatusEl = document.getElementById('room-status');
    this.roomSpectatorsEl = document.getElementById('room-spectators');
    this.hostControls = document.getElementById('host-controls');

    // Игра
    this.gameContainer = document.getElementById('game-container');
    this.playersList = document.getElementById('players-list');
    this.roundDisplay = document.getElementById('round-display');
    this.currentPlayerEl = document.getElementById('current-player');
    this.observedControls = document.getElementById('observed-controls');
    this.observedPower = document.getElementById('observed-power');
    this.observedWeapon = document.getElementById('observed-weapon');
    this.timeValue = document.getElementById('time-value');
    this.timerEl = document.getElementById('timer');
    this.moneyValue = document.getElementById('money-value');
    this.activeWeaponEl = document.getElementById('active-weapon');
    this.inventoryModal = document.getElementById('inventory-modal');
    this.inventoryGrid = document.getElementById('inventory-grid');
    this.inventoryTitle = document.getElementById('inventory-title');
    this.inventoryHint = document.getElementById('inventory-hint');
    this.btnOpenShop = document.getElementById('btn-open-shop');
    this.shopCountdown = document.getElementById('shop-countdown');
    this.shopCountdownModal = document.getElementById('shop-countdown-modal');
    this.shopModal = document.getElementById('shop-modal');
    this.shopGrid = document.getElementById('shop-grid');
    this.shopMoney = document.getElementById('shop-money');
    this.shopTitle = document.getElementById('shop-title');
    this.sidebarEl = document.getElementById('sidebar');
    this.messagePanel = document.getElementById('message-panel');
    this.messageText = document.getElementById('message-text');

    // Пауза между раундами
    this.interroundOverlay = document.getElementById('interround-overlay');
    this.interroundTitle = document.getElementById('interround-title');
    this.interroundWinner = document.getElementById('interround-winner');
    this.interroundCountdown = document.getElementById('interround-countdown');
    this.interroundSlots = document.getElementById('interround-slots');
    this.interroundHint = document.getElementById('interround-hint');
  }

  // ============================================
  // СЕТЕВЫЕ СОБЫТИЯ
  // ============================================

  setupNetworkListeners() {
    const net = window.network;

    net.on('need_join', () => this.showEntryScreen());
    net.on('connection_lost', () => this.showMessage('Связь потеряна. Переподключение...'));

    net.on('room_created', (d) => {
      this.showRoomScreen();
      if (d.room) this.applyRoomState(d.room);
    });

    net.on('joined_room', (d) => {
      this.showRoomScreen();
      if (d.spectator) {
        this.showMessage('Вы наблюдаете за игрой');
      }
      if (d.room) this.applyRoomState(d.room);
    });

    net.on('join_failed', (d) => {
      this.showEntryScreen();
      this.entryError.textContent = d.reason === 'Комната не найдена' ? 'КОМНАТА НЕ НАЙДЕНА' : 'НЕ УДАЛОСЬ ВОЙТИ';
      this.entryError.classList.remove('hidden');
    });

    net.on('rejoin_result', (d) => {
      if (d.ok) {
        this.showGameScreen();
        if (d.room) this.applyRoomState(d.room);
        const snap = d.snapshot;
        if (snap && (snap.status === 'playing' || snap.status === 'interRound')) {
          this.restoreGameFromSnapshot(snap);
        }
        if (d.inventory) {
          this.inventory = d.inventory;
          this.items = d.items || {};
          this.shield = d.shield || 0;
          this.activeWeaponId = d.activeWeaponId || 'baby_missile';
          this.updateInventoryDisplay();
        }
        this.showMessage('Вы вернулись в бой!');
      } else {
        this.showEntryScreen();
      }
    });

    net.on('game_snapshot', (snap) => {
      this.showGameScreen();
      if (snap && (snap.status === 'playing' || snap.status === 'interRound')) {
        this.restoreGameFromSnapshot(snap);
      }
    });

    net.on('room_state', (d) => this.applyRoomState(d));
    net.on('shop_state', (d) => this.handleShopState(d));
    net.on('chat_message', (d) => this.appendChat(d));
    net.on('chat_history', (d) => {
      this.clearChat();
      (d.messages || []).forEach(m => this.appendChat(m));
    });
    net.on('kicked', () => {
      this.roomState = null;
      this.showEntryScreen();
      this.entryError.textContent = 'ВАС УДАЛИЛИ ИЗ КОМНАТЫ';
      this.entryError.classList.remove('hidden');
    });
    net.on('room_launched', () => this.showMessage('Лобби запущено — делитесь ссылкой!'));
    net.on('host_changed', (d) => {
      if (d.hostId === window.network.playerId) this.showMessage('Теперь вы хост');
    });

    net.on('match_start', (d) => this.handleMatchStart(d));
    net.on('round_start', (d) => this.handleRoundStart(d));
    net.on('turn_start', (d) => this.handleTurnStart(d));
    net.on('aim_update', (d) => this.handleAimUpdate(d));
    net.on('weapon_selected', (d) => this.handleWeaponSelected(d));
    net.on('interface_action', (d) => this.handleInterfaceAction(d));
    net.on('shot', () => {
      this.firePending = false;
      window.inputHandler?.unlockFire();
    });
    net.on('turn_timeout', (d) => this.handleTurnTimeout(d));
    net.on('players_update', (d) => this.handlePlayersUpdate(d));
    net.on('player_disconnected', (d) => {
      this.showMessage(`${d.name} потерял связь (${Math.round(d.reconnectWindowMs / 1000)}c на возврат)`);
    });
    net.on('money_update', (d) => this.handleMoneyUpdate(d));
    net.on('inventory_update', (d) => {
      this.remoteInventories[d.playerId] = {
        inventory: d.inventory || {},
        items: d.items || {},
        shield: d.shield || 0,
        activeWeaponId: d.activeWeaponId || 'baby_missile'
      };
      if (d.playerId === window.network.playerId) {
        this.inventory = d.inventory || this.inventory;
        if (d.items) this.items = d.items;
        if (d.shield !== undefined) this.shield = d.shield;
        if (d.activeWeaponId) this.activeWeaponId = d.activeWeaponId;
        this.updateInventoryDisplay();
        this.updateShopDisplay();
      }
      if (this.inventoryViewPlayerId === d.playerId) this.updateInventoryDisplay();
      if (this.shopViewPlayerId === d.playerId) this.updateShopDisplay();
    });

    net.on('shield_up', (d) => {
      if (d.playerId === window.network.playerId) {
        this.shield = d.shield;
        this.updateInventoryDisplay();
      }
      const p = this.players[d.playerId];
      if (p) this.showMessage(`${p.name}: щит поднят (${d.shield})`);
    });

    net.on('shield_hit', (d) => {
      if (d.playerId === window.network.playerId) {
        this.shield = d.shield;
        this.updateInventoryDisplay();
      }
      if (d.broken) {
        const p = this.players[d.playerId];
        if (p) this.showMessage(`${p.name}: щит разрушен`);
      }
    });

    net.on('parachute_used', (d) => {
      const p = this.players[d.playerId];
      if (p) this.showMessage(`${p.name}: парашют раскрыт, падение с ${d.distance}px без урона`);
    });

    net.on('item_used', (d) => {
      const p = this.players[d.playerId];
      if (p) this.showMessage(`${p.name} применяет: ${d.name}`);
    });
    net.on('death', (d) => this.handleDeath(d));
    net.on('round_end', (d) => this.handleRoundEnd(d));
    net.on('inter_round', (d) => this.handleInterRound(d));
    net.on('match_end', (d) => this.handleMatchEnd(d));
    net.on('match_reset', () => this.handleMatchReset());
    net.on('error', (d) => {
      if (this.firePending) {
        this.firePending = false;
        window.inputHandler?.unlockFire();

        // Сервер отклонил выстрел — ход остался нашим, возвращаем управление
        if (this.currentPlayerId === window.network.playerId) {
          this.isMyTurn = true;
          if (this.currentPlayerEl) this.currentPlayerEl.textContent = '► ВАШ ХОД ◄';
        }
      }
      this.showMessage(d.message);
    });
  }

  setupEventHandlers() {
    this.setupAccountHandlers();
    this.setupChat();

    // ==== Вход ====
    // Позывной запоминается: showEntryScreen подставит его при следующем заходе
    const rememberName = (name) => localStorage.setItem('bg_name', name);

    document.getElementById('btn-create').addEventListener('click', () => {
      const name = this.entryName.value.trim();
      if (!name) { this.entryName.focus(); return; }
      rememberName(name);
      window.network.createRoom(name, this.selectedColorIdx);
    });

    const joinWith = (asSpectator, roomCode) => {
      const name = this.entryName.value.trim();
      const code = (roomCode || this.entryCode.value).trim().toUpperCase();
      if (!name || !code) return;
      rememberName(name);
      window.network.joinRoom(
        code, name, this.selectedColorIdx, asSpectator,
        this.entryRoomPassword ? this.entryRoomPassword.value : ''
      );
    };

    document.getElementById('btn-join').addEventListener('click', () => joinWith(false));
    document.getElementById('btn-spectate').addEventListener('click', () => joinWith(true));
    this.joinWith = joinWith;

    document.getElementById('btn-rooms')?.addEventListener('click', () => this.showRooms());
    document.getElementById('btn-refresh-rooms')?.addEventListener('click', () => this.showRooms());
    document.getElementById('btn-close-rooms')?.addEventListener('click', () => this.closeRooms());
    this.roomsModal?.addEventListener('click', (e) => {
      if (e.target === this.roomsModal) this.closeRooms();
    });

    document.getElementById('btn-save-settings')?.addEventListener('click', () => this.saveSettings());

    // Пока хост правит поля, room_state их не перетирает
    ['set-name', 'set-rounds', 'set-turn', 'set-money', 'set-wind', 'set-wind-each-turn', 'set-public', 'set-password']
      .forEach(id => document.getElementById(id)?.addEventListener('input', () => { this.settingsDirty = true; }));

    this.entryName.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.getElementById('btn-create').click();
    });
    this.entryCode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.getElementById('btn-join').click();
    });

    // ==== Комната ====
    document.getElementById('btn-copy-link').addEventListener('click', () => {
      const url = this.roomShareUrl();
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(() => this.showMessage('Ссылка скопирована'));
      } else {
        this.showMessage(url);
      }
    });

    document.getElementById('btn-leave-room').addEventListener('click', () => {
      window.network.leaveRoom();
      this.showEntryScreen();
    });

    document.getElementById('btn-add-human').addEventListener('click', () => {
      window.network.addSlot('human');
    });

    document.getElementById('btn-add-bot').addEventListener('click', () => {
      window.network.addSlot('bot', 'easy');
    });

    document.getElementById('btn-launch').addEventListener('click', () => {
      window.network.launch();
    });

    document.getElementById('btn-start').addEventListener('click', () => {
      window.network.startMatch();
    });

    // ==== Магазин (модальное окно) ====
    this.btnOpenShop?.addEventListener('click', () => this.openShop());
    document.getElementById('btn-close-shop')?.addEventListener('click', () => this.closeShop());
    this.shopModal?.addEventListener('click', (e) => {
      if (e.target === this.shopModal) this.closeShop();
    });

    document.getElementById('btn-open-inventory')?.addEventListener('click', () => this.openInventory());
    document.getElementById('btn-close-inventory')?.addEventListener('click', () => this.closeInventory());
    this.inventoryModal?.addEventListener('click', (e) => {
      if (e.target === this.inventoryModal) this.closeInventory();
    });

    document.getElementById('btn-leave-game')?.addEventListener('click', () => {
      window.network.leaveRoom();
      this.handleMatchReset();
      this.showEntryScreen();
      this.showMessage('Вы покинули матч');
    });

    // Горячие клавиши (не срабатывают в полях ввода)
    document.addEventListener('keydown', (e) => {
      if (document.activeElement && document.activeElement.tagName === 'INPUT') {
        // Escape возвращает управление игре из поля чата
        if (e.code === 'Escape') document.activeElement.blur();
        return;
      }

      if (e.code === 'KeyT') {
        const input = document.querySelector('#chat-panel .chat-input');
        if (input) { e.preventDefault(); input.focus(); }
        return;
      }

      if (e.code === 'KeyB') {
        this.shopModal?.classList.contains('visible') ? this.closeShop() : this.openShop();
      } else if (e.code === 'KeyI') {
        this.inventoryModal?.classList.contains('visible') ? this.closeInventory() : this.openInventory();
      } else if (e.code === 'Tab') {
        e.preventDefault();
        this.cycleWeapon();
      } else if (e.code === 'Escape') {
        this.closeShop();
        this.closeInventory();
        this.closeLeaderboard();
        this.closeRooms();
      }
    });

    // ==== Выстрел и вращение ствола ====
    window.inputHandler.setOnFireCallback((angle, power) => {
      const modalOpen = this.shopModal?.classList.contains('visible') || this.inventoryModal?.classList.contains('visible');
      if (this.isMyTurn && !modalOpen && this.gameContainer.classList.contains('visible')) {
        this.isMyTurn = false;
        this.firePending = true;
        if (this.currentPlayerEl) this.currentPlayerEl.textContent = 'ВЫСТРЕЛ...';
        window.network.fire(angle, power, this.getActiveWeapon());
        return true;
      } else if (this.currentPlayerId) {
        const current = this.players[this.currentPlayerId];
        this.showMessage(`Сейчас ход: ${current?.name || 'другого игрока'}`);
      } else {
        this.showMessage('Ход ещё не начался');
      }
      return false;
    });

    window.inputHandler.setOnAngleChangeCallback((angle, change) => {
      const gs = this.scene.get('GameScene');
      const myId = window.network.playerId;
      const tank = gs && myId ? gs.tanks[myId] : null;
      if (tank) tank.setAngle(angle);
      if (change?.user && change.delta) window.sound?.turret(change.delta);
    });

    window.inputHandler.setOnAimChangeCallback((angle, power, change) => {
      const myId = window.network.playerId;
      if (!myId) return;
      this.players[myId] = { ...this.players[myId], angle, power };
      if (change?.user && (change.angleDelta || change.powerDelta)) {
        this.queueAimUpdate(angle, power);
      }
      this.renderObservedControls();
    });
  }

  // ============================================
  // ЭКРАН ВХОДА
  // ============================================

  showEntryScreen() {
    this.entryScreen.classList.remove('hidden');
    this.roomScreen.classList.add('hidden');
    this.gameContainer.classList.remove('visible');
    this.interroundOverlay.classList.remove('visible');

    // Ссылка с кодом комнаты? Подставим код
    const params = new URLSearchParams(location.search);
    const room = params.get('room');
    if (room) {
      this.entryCode.value = room.toUpperCase();
    }

    const savedName = localStorage.getItem('bg_name');
    if (savedName) this.entryName.value = savedName;
  }

  renderColorPicker() {
    const palette = window.CONSTANTS.PALETTE;
    this.entryColors.innerHTML = palette.map((c, i) =>
      `<div class="color-swatch ${i === this.selectedColorIdx ? 'selected' : ''}" data-idx="${i}" style="background:${c.css}" title="${c.name}"></div>`
    ).join('');

    this.entryColors.querySelectorAll('.color-swatch').forEach(sw => {
      sw.addEventListener('click', () => {
        this.selectedColorIdx = parseInt(sw.dataset.idx, 10);
        this.entryColors.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('selected'));
        sw.classList.add('selected');
      });
    });
  }

  // ============================================
  // ЭКРАН КОМНАТЫ
  // ============================================

  showRoomScreen() {
    this.entryScreen.classList.add('hidden');
    this.roomScreen.classList.remove('hidden');
    this.gameContainer.classList.remove('visible');
  }

  showGameScreen() {
    this.entryScreen.classList.add('hidden');
    this.roomScreen.classList.add('hidden');
    this.gameContainer.classList.add('visible');
    this.sidebarEl.classList.toggle('spectator', window.network.isSpectator());
  }

  // ============================================
  // ЧАТ
  // ============================================

  setupChat() {
    // Блоков два (лобби и сайдбар), поведение общее
    document.querySelectorAll('.chat-input').forEach(input => {
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        this.sendChat(input);
      });
    });

    document.querySelectorAll('.chat-send').forEach(btn => {
      const input = btn.parentElement.querySelector('.chat-input');
      btn.addEventListener('click', () => this.sendChat(input));
    });
  }

  sendChat(input) {
    const text = input.value.trim();
    if (!text) return;
    window.network.sendChat(text);
    input.value = '';
  }

  appendChat(msg) {
    const line = document.createElement('div');

    if (msg.system) {
      line.className = 'chat-line chat-system';
      line.textContent = msg.text;
    } else {
      line.className = 'chat-line';
      const color = msg.colorIdx !== null && msg.colorIdx !== undefined
        ? (window.CONSTANTS.PALETTE[msg.colorIdx]?.css || '#9dffb0')
        : '#7bbd8a';
      const tag = msg.isSpectator ? ' (зритель)' : '';
      line.innerHTML =
        `<span class="chat-author" style="color:${color}">${escapeHtml(msg.name)}${tag}:</span> ` +
        `<span class="chat-text">${escapeHtml(msg.text)}</span>`;
    }

    document.querySelectorAll('.chat-log').forEach(log => {
      log.appendChild(line.cloneNode(true));
      log.scrollTop = log.scrollHeight;
    });
  }

  clearChat() {
    document.querySelectorAll('.chat-log').forEach(log => { log.innerHTML = ''; });
  }

  // ============================================
  // СПИСОК ОТКРЫТЫХ КОМНАТ
  // ============================================

  async showRooms() {
    if (!this.roomsModal) return;
    this.roomsModal.classList.add('visible');
    this.roomsList.innerHTML = '<div class="room-listing">загрузка...</div>';

    const phases = {
      awaiting: 'ждет игроков', playing: 'идет бой',
      interRound: 'пауза между раундами', matchEnd: 'матч завершен'
    };

    try {
      const rooms = await window.network.fetchRooms();
      if (rooms.length === 0) {
        this.roomsList.innerHTML = '<div class="room-listing">Открытых комнат нет — создайте свою</div>';
        return;
      }

      this.roomsList.innerHTML = rooms.map(r => `
        <div class="room-listing">
          <span class="rl-name">${escapeHtml(r.name)}${r.hasPassword ? ' <span class="rl-lock">🔒</span>' : ''}</span>
          <span class="rl-code">${r.id}</span>
          <span class="rl-phase">${phases[r.phase] || r.phase}</span>
          <span class="rl-slots">игроков ${r.players}/${r.slots} · свободно ${r.freeHumanSlots}</span>
          <span class="rl-rules">${r.rounds} р. · ${r.turnSec}с</span>
          <button class="rl-join" data-room="${r.id}">${r.freeHumanSlots > 0 ? 'ВОЙТИ' : 'НАБЛЮДАТЬ'}</button>
        </div>
      `).join('');

      this.roomsList.querySelectorAll('.rl-join').forEach(btn => {
        btn.addEventListener('click', () => {
          const room = rooms.find(r => r.id === btn.dataset.room);
          this.entryCode.value = btn.dataset.room;
          if (room && room.hasPassword && this.entryRoomPassword && !this.entryRoomPassword.value) {
            this.closeRooms();
            this.entryRoomPassword.focus();
            this.showMessage('Комната под паролем — введите его и нажмите ВОЙТИ');
            return;
          }
          this.closeRooms();
          this.joinWith(!room || room.freeHumanSlots === 0, btn.dataset.room);
        });
      });
    } catch (e) {
      this.roomsList.innerHTML = `<div class="room-listing">Ошибка: ${escapeHtml(e.message)}</div>`;
    }
  }

  closeRooms() {
    this.roomsModal?.classList.remove('visible');
  }

  // ============================================
  // НАСТРОЙКИ КОМНАТЫ
  // ============================================

  renderSettings(state, isHost) {
    const s = state.settings;
    if (!s || !this.roomSettingsView) return;

    const lock = s.hasPassword ? ' · под паролем' : '';
    const visibility = s.isPublic ? 'публичная' : 'приватная';
    this.roomSettingsView.textContent =
      `${s.name || 'Комната ' + state.roomId} · ${visibility}${lock} · раундов ${s.rounds}` +
      ` · ход ${s.turnSec}с · старт $${s.startMoney} · ветер до ${s.maxWind}` +
      ` · ${s.windChangesEachTurn ? 'меняется каждый ход' : 'один на раунд'}`;

    const editable = isHost && state.phase !== 'playing' && state.phase !== 'interRound';
    this.roomSettingsForm?.classList.toggle('hidden', !editable);
    if (!editable || this.settingsDirty) return;

    // Поля не перетираем, пока хост их правит (settingsDirty снимается после ПРИМЕНИТЬ)
    const set = (id, value) => { const el = document.getElementById(id); if (el) el.value = value; };
    set('set-name', s.name);
    set('set-rounds', s.rounds);
    set('set-turn', s.turnSec);
    set('set-money', s.startMoney);
    set('set-wind', s.maxWind);
    const windEachTurn = document.getElementById('set-wind-each-turn');
    if (windEachTurn) windEachTurn.checked = !!s.windChangesEachTurn;
    const pub = document.getElementById('set-public');
    if (pub) pub.checked = s.isPublic;
  }

  saveSettings() {
    const num = (id) => Number(document.getElementById(id)?.value);
    window.network.setSettings({
      name: document.getElementById('set-name')?.value || '',
      rounds: num('set-rounds'),
      turnSec: num('set-turn'),
      startMoney: num('set-money'),
      maxWind: num('set-wind'),
      windChangesEachTurn: !!document.getElementById('set-wind-each-turn')?.checked,
      isPublic: !!document.getElementById('set-public')?.checked,
      password: document.getElementById('set-password')?.value || ''
    });
    this.settingsDirty = false;
    this.showMessage('Настройки применены');
    window.sound?.click();
  }

  roomShareUrl() {
    return `${location.origin}/?room=${this.roomState ? this.roomState.roomId : ''}`;
  }

  applyRoomState(state) {
    this.roomState = state;
    if (state.shop) this.handleShopState(state.shop);
    this.roomCodeEl.textContent = state.roomId;

    const phaseLabels = {
      setup: 'НАСТРОЙКА СОСТАВА',
      awaiting: 'ОЖИДАНИЕ ИГРОКОВ — ссылка активна',
      playing: `ИГРА ИДЕТ · РАУНД ${state.round}/${state.maxRounds}`,
      interRound: 'ПАУЗА МЕЖДУ РАУНДАМИ',
      matchEnd: 'МАТЧ ЗАВЕРШЕН'
    };
    this.roomPhaseLabel.textContent = phaseLabels[state.phase] || state.phase;

    const myId = window.network.playerId;
    const isHost = myId && state.hostId === myId;
    const inMatch = state.phase === 'playing' || state.phase === 'interRound';

    this.renderSettings(state, isHost);

    // Кнопки хоста
    this.hostControls.classList.toggle('hidden', !isHost || inMatch);
    document.getElementById('btn-launch').classList.toggle('hidden', state.phase !== 'setup');
    document.getElementById('btn-start').classList.toggle('hidden', state.phase !== 'awaiting');
    document.getElementById('btn-add-human').disabled = state.slots.length >= window.CONSTANTS.ROOM.maxSlots;
    document.getElementById('btn-add-bot').disabled = state.slots.length >= window.CONSTANTS.ROOM.maxSlots;

    // Слоты
    this.renderSlots(state, isHost, inMatch);

    // Зрители
    this.roomSpectatorsEl.innerHTML = state.spectators
      .map(s => escapeHtml(s.name)).join(', ');

    // Статус
    const humans = state.slots.filter(s => s.kind === 'human' && s.player).length;
    const freeHuman = state.slots.filter(s => s.kind === 'human' && !s.player).length;
    const bots = state.slots.filter(s => s.kind === 'bot').length;

    if (state.phase === 'setup') {
      this.roomStatusEl.textContent = `Настройте состав. Сейчас: людей ${humans}, ботов ${bots}`;
    } else if (state.phase === 'awaiting') {
      this.roomStatusEl.textContent = `Ждем игроков: свободно слотов ${freeHuman}. Ботов: ${bots}. ${isHost ? 'Нажмите НАЧАТЬ МАТЧ, когда готовы.' : 'Ждите старта от хоста.'}`;
    }
  }

  renderSlots(state, isHost, inMatch) {
    const myId = window.network.playerId;

    this.roomSlotsEl.innerHTML = state.slots.map((slot, i) => {
      const colorStyle = `style="background:${slot.color}"`;
      let inner = '';

      if (slot.player) {
        const me = slot.player.id === myId ? ' me-slot' : '';
        const diff = slot.player.isBot && slot.player.difficulty
          ? `<span class="slot-difficulty">[${DIFF_LABELS[slot.player.difficulty]}]</span>` : '';
        const hostTag = slot.player.id === state.hostId ? ' <span style="color:#ffd24a">(хост)</span>' : '';
        inner = `
          <div class="slot-top">
            <div class="slot-color" ${colorStyle}></div>
            <span class="slot-name">${escapeHtml(slot.player.name)}${hostTag}</span>
            ${diff}
          </div>
          <div class="slot-kind">${slot.player.isBot ? 'БОТ' : (slot.player.isGuest ? 'ГОСТЬ' : 'ИГРОК')}${slot.player.connected === false ? ' · ОФФЛАЙН' : ''}</div>
        `;
      } else if (slot.kind === 'human') {
        inner = `
          <div class="slot-top">
            <div class="slot-color" ${colorStyle}></div>
            <span class="slot-name" style="color:#3a5a42">-- СВОБОДНО --</span>
            <button class="slot-claim" data-slot="${i}">ЗАНЯТЬ</button>
          </div>
          <div class="slot-kind">СЛОТ ИГРОКА</div>
        `;
      } else {
        inner = `
          <div class="slot-top">
            <div class="slot-color" ${colorStyle}></div>
            <span class="slot-name" style="color:#ff77ff">Бот</span>
          </div>
          <div class="slot-kind">СЛОТ БОТА · ${DIFF_LABELS[slot.difficulty] || ''}</div>
        `;
      }

      // Управление хоста
      let hostCtl = '';
      if (isHost) {
        if (!inMatch && slot.player && slot.player.id !== state.hostId) {
          hostCtl = `
            <div class="slot-host-controls">
              <button class="ctl-kick" data-slot="${i}">ВЫГНАТЬ</button>
            </div>
          `;
        } else if (!inMatch && !slot.player) {
          hostCtl = `
            <div class="slot-host-controls">
              <select data-slot="${i}" class="ctl-kind">
                <option value="human" ${slot.kind === 'human' ? 'selected' : ''}>Игрок</option>
                <option value="bot" ${slot.kind === 'bot' ? 'selected' : ''}>Бот</option>
              </select>
              <select data-slot="${i}" class="ctl-diff" ${slot.kind !== 'bot' ? 'style="display:none"' : ''}>
                <option value="easy" ${slot.difficulty === 'easy' ? 'selected' : ''}>Легко</option>
                <option value="medium" ${slot.difficulty === 'medium' ? 'selected' : ''}>Средне</option>
                <option value="hard" ${slot.difficulty === 'hard' ? 'selected' : ''}>Сложно</option>
              </select>
              <button class="ctl-remove" data-slot="${i}">УБРАТЬ</button>
            </div>
          `;
        } else if (inMatch && slot.kind === 'bot') {
          hostCtl = `
            <div class="slot-host-controls">
              <select data-slot="${i}" class="ctl-kind">
                <option value="bot" selected>Бот</option>
                <option value="human">Игрок (освободить)</option>
              </select>
              <select data-slot="${i}" class="ctl-diff">
                <option value="easy" ${slot.difficulty === 'easy' ? 'selected' : ''}>Легко</option>
                <option value="medium" ${slot.difficulty === 'medium' ? 'selected' : ''}>Средне</option>
                <option value="hard" ${slot.difficulty === 'hard' ? 'selected' : ''}>Сложно</option>
              </select>
            </div>
          `;
        }
      }

      return `<div class="room-slot ${slot.player ? '' : 'empty-slot'}">${inner}${hostCtl}</div>`;
    }).join('');

    // Обработчики
    this.roomSlotsEl.querySelectorAll('.slot-claim').forEach(btn => {
      btn.addEventListener('click', () => {
        window.network.claimSlot(parseInt(btn.dataset.slot, 10), this.selectedColorIdx);
      });
    });

    this.roomSlotsEl.querySelectorAll('.ctl-kick').forEach(btn => {
      btn.addEventListener('click', () => {
        window.network.kickSlot(parseInt(btn.dataset.slot, 10));
      });
    });

    this.roomSlotsEl.querySelectorAll('.ctl-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        window.network.removeSlot(parseInt(btn.dataset.slot, 10));
      });
    });

    this.roomSlotsEl.querySelectorAll('.ctl-kind').forEach(sel => {
      sel.addEventListener('change', () => {
        const idx = parseInt(sel.dataset.slot, 10);
        const diffSel = this.roomSlotsEl.querySelector(`.ctl-diff[data-slot="${idx}"]`);
        window.network.setSlot(idx, sel.value, diffSel ? diffSel.value : 'easy');
      });
    });

    this.roomSlotsEl.querySelectorAll('.ctl-diff').forEach(sel => {
      sel.addEventListener('change', () => {
        const idx = parseInt(sel.dataset.slot, 10);
        window.network.setSlot(idx, 'bot', sel.value);
      });
    });
  }

  // ============================================
  // ИГРА
  // ============================================

  handleMatchStart(data) {
    this.players = {};
    this.remoteInventories = {};
    this.sharedModal = null;
    (data.players || []).forEach(p => {
      this.players[p.id] = { ...p, angle: p.angle ?? 90, power: p.power ?? 700 };
    });

    this.maxRounds = data.rounds || 5;
    this.round = 0;
    this.money = this.players[window.network.playerId]?.money ?? 500;
    this.inventory = { baby_missile: Infinity };
    this.items = {};
    this.shield = 0;
    this.activeWeaponId = 'baby_missile';

    this.updateMoneyDisplay();
    this.updatePlayersList();
    this.updateInventoryDisplay();
    this.setupShop();
    this.showGameScreen();
    this.showMessage('Матч начался!');
    window.inputHandler.reset();
  }

  restoreGameFromSnapshot(snap) {
    this.players = {};
    (snap.players || []).forEach(p => {
      this.players[p.id] = { ...p };
    });
    (snap.inventories || []).forEach(data => {
      this.remoteInventories[data.playerId] = {
        inventory: data.inventory || {},
        items: data.items || {},
        shield: data.shield || 0,
        activeWeaponId: data.activeWeaponId || 'baby_missile'
      };
    });
    this.round = snap.round || 0;
    this.maxRounds = snap.maxRounds || 5;

    const me = this.players[window.network.playerId];
    this.money = me ? me.money : 500;
    this.handleShopState(snap.shop || { open: false, closesAt: 0, round: 0 });

    this.updateMoneyDisplay();
    this.updatePlayersList();
    this.setupShop();
    this.showGameScreen();

    if (snap.currentPlayerId) {
      this.handleTurnStart({
        playerId: snap.currentPlayerId,
        timeRemaining: snap.timeRemaining,
        wind: snap.wind
      });
    }
    if (snap.interface) {
      this.handleInterfaceAction({ ...snap.interface, open: true });
    }
  }

  handleRoundStart(data) {
    this.round = data.round || 0;
    this.maxRounds = data.maxRounds || this.maxRounds;

    (data.players || []).forEach(p => {
      this.players[p.id] = { ...this.players[p.id], ...p };
    });

    this.updateWindDisplay(data.wind || 0);
    this.updatePlayersList();
    this.updateInventoryDisplay();
    this.updateRoundDisplay();
    this.interroundOverlay.classList.remove('visible');
    this.showMessage(`Раунд ${this.round}/${this.maxRounds}. Ветер: ${(data.wind || 0).toFixed(1)}`);
  }

  handleTurnStart(data) {
    this.currentPlayerId = data.playerId;
    this.isMyTurn = data.playerId === window.network.playerId;

    // Новый ход всегда снимает блокировку выстрела, чем бы ни кончился прошлый
    this.firePending = false;
    window.inputHandler?.unlockFire();
    this.handleShopState({ open: false, closesAt: 0, round: this.round });

    const player = this.players[data.playerId];
    if (this.currentPlayerEl) {
      const label = player ? player.name : '...';
      this.currentPlayerEl.textContent = this.isMyTurn ? '► ВАШ ХОД ◄' : `Ход: ${label}${player?.isBot ? ' (бот)' : ''}`;
      this.currentPlayerEl.classList.toggle('my-turn', this.isMyTurn);
    }

    if (data.wind !== undefined) this.updateWindDisplay(data.wind);

    const ih = window.inputHandler;
    if (ih && this.isMyTurn && player) {
      ih.setAngle(player.angle ?? 90);
      ih.setPower(player.power ?? 700);
    }

    this.startTimer(data.timeRemaining);
    this.updatePlayersList();
    this.renderObservedControls();
  }

  queueAimUpdate(angle, power) {
    this.pendingAimUpdate = { angle, power };
    if (this.aimSyncTimer) return;

    const flush = () => {
      this.aimSyncTimer = null;
      const pending = this.pendingAimUpdate;
      this.pendingAimUpdate = null;
      if (pending) window.network.updateAim(pending.angle, pending.power);
    };
    this.aimSyncTimer = setTimeout(flush, 50);
  }

  handleAimUpdate(data) {
    if (!data?.playerId) return;
    const previousAngle = this.players[data.playerId]?.angle;
    this.players[data.playerId] = { ...this.players[data.playerId], ...data };

    if (data.playerId === window.network.playerId) {
      const ih = window.inputHandler;
      if (ih && ih.getAngle() !== data.angle) ih.setAngle(data.angle);
      if (ih && ih.getPower() !== data.power) ih.setPower(data.power);
    } else if (Number.isFinite(previousAngle) && previousAngle !== data.angle) {
      window.sound?.turret(data.angle - previousAngle);
    }
    this.renderObservedControls();
  }

  handleWeaponSelected(data) {
    if (!data?.playerId) return;
    this.players[data.playerId] = {
      ...this.players[data.playerId],
      activeWeaponId: data.weaponId
    };
    const remote = this.remoteInventories[data.playerId];
    if (remote) remote.activeWeaponId = data.weaponId;
    if (data.playerId === window.network.playerId) {
      this.activeWeaponId = data.weaponId;
      this.updateInventoryDisplay();
    }
    this.renderObservedControls();
  }

  renderObservedControls() {
    const player = this.players[this.currentPlayerId];
    const visible = !!player;
    this.observedControls?.classList.toggle('hidden', !visible);
    if (!visible) return;

    const weaponId = player.activeWeaponId ||
      this.remoteInventories[player.id]?.activeWeaponId || 'baby_missile';
    const weapon = window.WEAPONS?.[weaponId];
    if (this.observedPower) this.observedPower.textContent = `Мощность ${player.name}: ${player.power ?? 700} / 1000`;
    if (this.observedWeapon) this.observedWeapon.textContent = `Оружие: ${weapon?.name || weaponId}`;
  }

  handleTurnTimeout(data) {
    const p = this.players[data.playerId];
    if (p) this.showMessage(`${p.name}: время вышло, ход пропущен`);
  }

  startTimer(timeMs) {
    if (this.timerInterval) clearInterval(this.timerInterval);

    let timeLeft = Math.max(0, Math.ceil((timeMs || 0) / 1000));

    const render = () => {
      if (this.timeValue) this.timeValue.textContent = timeLeft;
      if (this.timerEl) this.timerEl.classList.toggle('low', timeLeft <= 10);
    };
    render();

    this.timerInterval = setInterval(() => {
      timeLeft = Math.max(0, timeLeft - 1);
      render();
      if (timeLeft <= 0) clearInterval(this.timerInterval);
    }, 1000);
  }

  handlePlayersUpdate(data) {
    (data.players || []).forEach(p => {
      this.players[p.id] = { ...this.players[p.id], ...p };
    });

    const me = this.players[window.network.playerId];
    if (me && me.money !== undefined) {
      this.money = me.money;
      this.updateMoneyDisplay();
      this.setupShopRefresh();
    }

    this.updatePlayersList();
    this.renderObservedControls();
  }

  handleMoneyUpdate(data) {
    if (data.playerId === window.network.playerId && data.amount > 0) {
      const reasons = {
        terrain: 'разрушение грунта', damage: 'урон', kill: 'убийство', round_win: 'бонус за раунд'
      };
      this.showMessage(`+$${data.amount} — ${reasons[data.reason] || data.reason}`);
    }
  }

  handleInterfaceAction(data) {
    if (!data?.playerId || (data.panel !== 'shop' && data.panel !== 'inventory')) return;
    const isLocalActor = data.playerId === window.network.playerId;

    if (!data.open) {
      if (data.panel === 'shop' && (isLocalActor || this.shopViewPlayerId === data.playerId)) {
        this.closeShop({ notify: false });
      }
      if (data.panel === 'inventory' && (isLocalActor || this.inventoryViewPlayerId === data.playerId)) {
        this.closeInventory({ notify: false });
      }
      if (this.sharedModal?.playerId === data.playerId && this.sharedModal?.panel === data.panel) {
        this.sharedModal = null;
      }
      return;
    }

    if (isLocalActor) return;
    this.sharedModal = { playerId: data.playerId, panel: data.panel };

    if (data.panel === 'shop') {
      this.closeInventory({ notify: false });
      this.shopViewPlayerId = data.playerId;
      this.shopReadOnly = true;
      this.shopModal?.classList.add('read-only', 'visible');
      this.updateShopDisplay();
      this.renderShopCountdown();
    } else {
      this.closeShop({ notify: false });
      this.inventoryViewPlayerId = data.playerId;
      this.inventoryReadOnly = true;
      this.inventoryModal?.classList.add('read-only', 'visible');
      this.updateInventoryDisplay();
    }
  }

  handleDeath(data) {
    const p = this.players[data.playerId];
    const killer = data.killerId ? this.players[data.killerId] : null;
    if (p) {
      this.showMessage(
        data.cause === 'fall'
          ? `${p.name} разбился при падении!${killer ? ' Сбросил: ' + killer.name : ''}`
          : `${p.name} уничтожен${killer ? ' (' + killer.name + ')' : ''}`
      );
    }
  }

  handleRoundEnd(data) {
    const winner = data.winnerId ? this.players[data.winnerId] : null;
    if (this.timerInterval) clearInterval(this.timerInterval);

    this.interroundTitle.textContent = winner ? `РАУНД ${data.round} — ПОБЕДА` : `РАУНД ${data.round} — ВСЕ УНИЧТОЖЕНЫ`;
    this.interroundWinner.textContent = winner ? `${winner.name} получает бонус за раунд` : '';
    this.interroundOverlay.classList.add('visible');
  }

  handleInterRound(data) {
    const isHost = this.roomState && this.roomState.hostId === window.network.playerId;
    const myId = window.network.playerId;

    this.interroundSlots.innerHTML = (this.roomState?.slots || []).map((slot, i) => {
      const who = slot.player
        ? escapeHtml(slot.player.name)
        : (slot.kind === 'human' ? 'свободно' : 'бот');
      let ctl = '';

      if (isHost && data.canEditSlots && slot.kind === 'bot') {
        ctl = `
          <select data-slot="${i}" class="ir-ctl-kind">
            <option value="bot" selected>Бот</option>
            <option value="human">Игрок</option>
          </select>
          <select data-slot="${i}" class="ir-ctl-diff">
            <option value="easy" ${slot.difficulty === 'easy' ? 'selected' : ''}>Легко</option>
            <option value="medium" ${slot.difficulty === 'medium' ? 'selected' : ''}>Средне</option>
            <option value="hard" ${slot.difficulty === 'hard' ? 'selected' : ''}>Сложно</option>
          </select>
        `;
      }

      return `<div class="room-slot">
        <div class="slot-top">
          <div class="slot-color" style="background:${slot.color}"></div>
          <span class="slot-name">${who}</span>
          <span class="slot-kind">${slot.kind === 'human' ? 'ИГРОК' : 'БОТ'}</span>
        </div>
        <div class="slot-host-controls">${ctl}</div>
      </div>`;
    }).join('');

    this.interroundSlots.querySelectorAll('.ir-ctl-kind').forEach(sel => {
      sel.addEventListener('change', () => {
        const idx = parseInt(sel.dataset.slot, 10);
        window.network.setSlot(idx, sel.value, 'easy');
      });
    });
    this.interroundSlots.querySelectorAll('.ir-ctl-diff').forEach(sel => {
      sel.addEventListener('change', () => {
        const idx = parseInt(sel.dataset.slot, 10);
        window.network.setSlot(idx, 'bot', sel.value);
      });
    });

    this.interroundHint.textContent = data.isLastRound
      ? 'Финальная таблица результатов...'
      : (isHost ? 'Хост: можно заменить ботов на игроков или сменить сложность' : 'Следующий раунд скоро...');

    // Обратный отсчет
    let left = Math.ceil((data.nextRoundIn || 20000) / 1000);
    this.interroundCountdown.textContent = left;
    if (this.interroundInterval) clearInterval(this.interroundInterval);
    this.interroundInterval = setInterval(() => {
      left--;
      if (left <= 0) {
        clearInterval(this.interroundInterval);
        return;
      }
      this.interroundCountdown.textContent = left;
    }, 1000);
  }

  handleMatchEnd(data) {
    if (this.timerInterval) clearInterval(this.timerInterval);
    if (this.interroundInterval) clearInterval(this.interroundInterval);
    this.interroundOverlay.classList.remove('visible');

    // Места считает сервер: раунды важнее фрагов, фраги важнее денег
    const scores = [...(data.finalScores || [])].sort((a, b) => (a.place || 99) - (b.place || 99));

    this.showMatchResults(scores);

    // Рейтинг мог измениться — обновляем профиль к возврату на экран входа
    window.network.fetchMe().then(me => {
      if (me) this.showProfile(me.user, me.stats, me.matches);
    });
  }

  handleMatchReset() {
    if (this.timerInterval) clearInterval(this.timerInterval);
    if (this.interroundInterval) clearInterval(this.interroundInterval);

    this.currentPlayerId = null;
    this.isMyTurn = false;
    document.getElementById('match-overlay')?.remove();
    this.interroundOverlay.classList.remove('visible');

    this.showRoomScreen();
    this.showMessage('Матч завершен. Можно изменить состав и начать новый');
  }

  // ============================================
  // МАГАЗИН / ИНВЕНТАРЬ / СПИСКИ
  // ============================================

  handleShopState(shop) {
    this.shop = {
      open: !!shop?.open,
      closesAt: Number(shop?.closesAt) || 0,
      round: Number(shop?.round) || this.round,
      playerId: shop?.playerId || null
    };

    if (!this.localShopEligible()) this.closeShop({ notify: false });
    this.renderShopCountdown();
    this.updateShopDisplay();
  }

  renderShopCountdown() {
    if (this.shopInterval) clearInterval(this.shopInterval);

    const render = () => {
      const left = Math.max(0, Math.ceil((this.shop.closesAt - Date.now()) / 1000));
      const visible = this.localShopEligible() && left > 0;
      const modalVisible = this.shop.open && left > 0 && (visible || this.shopReadOnly);
      const text = modalVisible ? `МАГАЗИН: ${left}с` : '';

      this.btnOpenShop?.classList.toggle('hidden', !visible);
      this.btnOpenShop?.toggleAttribute('disabled', !visible);
      this.shopCountdown?.classList.toggle('hidden', !visible);
      this.shopCountdownModal?.classList.toggle('hidden', !modalVisible);
      if (this.shopCountdown) this.shopCountdown.textContent = text;
      if (this.shopCountdownModal) this.shopCountdownModal.textContent = text;

      if (!modalVisible && this.shop.open) this.closeShop({ notify: false });
    };

    render();
    if (this.shop.open && this.shop.closesAt > Date.now()) {
      this.shopInterval = setInterval(render, 250);
    }
  }

  openShop() {
    if (!this.shopModal) return;
    if (window.network.isSpectator()) return;
    if (!this.localShopEligible() || this.shop.closesAt <= Date.now()) {
      this.showMessage('Магазин доступен перед матчем и в ваш первый ход каждого раунда');
      return;
    }
    this.closeInventory({ notify: true });
    this.shopViewPlayerId = window.network.playerId;
    this.shopReadOnly = false;
    this.shopModal.classList.remove('read-only');
    this.shopModal.classList.add('visible');
    this.updateShopDisplay();
    if (this.currentPlayerId === window.network.playerId) {
      window.network.interfaceAction('shop', true);
    }
    window.sound?.click();
  }

  closeShop({ notify = true } = {}) {
    const wasVisible = this.shopModal?.classList.contains('visible');
    const wasLocal = !this.shopReadOnly;
    this.shopModal?.classList.remove('visible');
    this.shopModal?.classList.remove('read-only');
    this.shopViewPlayerId = null;
    this.shopReadOnly = false;
    if (notify && wasVisible && wasLocal && this.currentPlayerId === window.network.playerId) {
      window.network.interfaceAction('shop', false);
    }
  }

  localShopEligible() {
    return this.shop.open &&
      (!this.shop.playerId || this.shop.playerId === window.network.playerId);
  }

  setupShop() {
    if (!this.shopGrid) return;
    if (window.network.isSpectator()) return;

    const weapons = Object.values(window.WEAPONS || {}).filter(w => !w.infinite);
    const items = Object.values(window.ITEMS || {});

    const weaponCards = weapons.map(weapon => {
      const pack = weapon.packSize ? `<span class="card-pack">×${weapon.packSize} за покупку</span>` : '';
      const desc = weapon.effect === 'add_earth'
        ? 'Создает холм земли: закопать себя или поставить стену врагу'
        : weapon.effect === 'smoke'
          ? 'Пристрелочный дым: без урона и кратера, след остается до следующего выстрела'
          : weapon.effect === 'roller'
            ? `Урон ${weapon.damage} · катится по склону в низину`
            : weapon.effect === 'mirv'
              ? `Урон ${weapon.damage} на боеголовку · распад на 3 в апексе`
              : weapon.effect === 'napalm'
                ? `Урон ${weapon.damage} на очаг · растекается по склону`
                : `Урон: ${weapon.damage} · Радиус: ${weapon.radius}`;

      return `
        <div class="shop-card" data-weapon="${weapon.id}">
          <div class="card-top weapon-card-top">
            ${window.WeaponPresentation.weaponIconSvg(weapon.presentation?.icon)}
            <span class="card-name">${weapon.name} ${pack}</span>
            <span class="card-price">$${weapon.price}</span>
          </div>
          <div class="card-desc">${desc}</div>
          <div class="card-owned" data-owned="${weapon.id}">в наличии: 0</div>
          <button class="card-buy" data-buy="${weapon.id}">КУПИТЬ</button>
        </div>
      `;
    }).join('');

    const itemCards = items.map(item => {
      const pack = item.packSize ? `<span class="card-pack">×${item.packSize} за покупку</span>` : '';
      return `
        <div class="shop-card item-card" data-item="${item.id}">
          <div class="card-top">
            <span class="card-name">${item.name} ${pack}</span>
            <span class="card-price">$${item.price}</span>
          </div>
          <div class="card-desc">${item.description}</div>
          <div class="card-owned" data-owned-item="${item.id}">в наличии: 0</div>
          <button class="card-buy" data-buy-item="${item.id}">КУПИТЬ</button>
        </div>
      `;
    }).join('');

    this.shopGrid.innerHTML =
      `<div class="shop-section">// СНАРЯДЫ</div>${weaponCards}` +
      `<div class="shop-section">// СНАРЯЖЕНИЕ</div>${itemCards}`;

    this.shopGrid.querySelectorAll('.card-buy[data-buy]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (this.shopReadOnly) return;
        const weapon = window.WEAPONS[btn.dataset.buy];
        if (weapon && weapon.price <= this.money) {
          window.network.buyWeapon(btn.dataset.buy);
          window.sound?.coin();
        }
      });
    });

    this.shopGrid.querySelectorAll('.card-buy[data-buy-item]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (this.shopReadOnly) return;
        const item = window.ITEMS[btn.dataset.buyItem];
        if (item && item.price <= this.money) {
          window.network.buyItem(btn.dataset.buyItem);
          window.sound?.coin();
        }
      });
    });

    this.updateShopDisplay();
  }

  updateShopDisplay() {
    if (!this.shopGrid) return;

    const viewId = this.shopViewPlayerId || window.network.playerId;
    const readOnly = this.shopReadOnly && viewId !== window.network.playerId;
    const viewPlayer = this.players[viewId] || {};
    const viewInventory = readOnly
      ? (this.remoteInventories[viewId]?.inventory || {})
      : this.inventory;
    const viewItems = readOnly
      ? (this.remoteInventories[viewId]?.items || {})
      : this.items;
    const viewMoney = readOnly ? (viewPlayer.money || 0) : this.money;

    if (this.shopTitle) {
      this.shopTitle.textContent = readOnly ? `АРСЕНАЛ — ${viewPlayer.name || 'ИГРОК'} (ПРОСМОТР)` : 'АРСЕНАЛ';
    }
    if (this.shopMoney) this.shopMoney.textContent = '$' + viewMoney;

    this.shopGrid.querySelectorAll('.shop-card').forEach(card => {
      const weapon = window.WEAPONS[card.dataset.weapon];
      const item = window.ITEMS ? window.ITEMS[card.dataset.item] : null;
      const goods = weapon || item;
      if (!goods) return;

      card.classList.toggle('too-expensive', goods.price > viewMoney);
      const buyButton = card.querySelector('.card-buy');
      if (buyButton) buyButton.disabled = readOnly || !this.localShopEligible() || goods.price > viewMoney;

      const owned = weapon
        ? (viewInventory[weapon.id] || 0)
        : (viewItems[item.id] || 0);

      const ownedEl = card.querySelector(
        weapon ? `[data-owned="${goods.id}"]` : `[data-owned-item="${goods.id}"]`
      );
      if (ownedEl) ownedEl.textContent = `в наличии: ${owned}`;
    });
  }

  setupShopRefresh() {
    this.updateShopDisplay();
  }

  updateInventoryDisplay() {
    if (!this.inventoryGrid) return;

    const weapons = window.WEAPONS || {};
    const itemDefs = window.ITEMS || {};
    const viewId = this.inventoryViewPlayerId || window.network.playerId;
    const readOnly = this.inventoryReadOnly && viewId !== window.network.playerId;
    const remote = this.remoteInventories[viewId] || {};
    const inventory = readOnly ? (remote.inventory || {}) : this.inventory;
    const items = readOnly ? (remote.items || {}) : this.items;
    const shield = readOnly ? (remote.shield || 0) : this.shield;
    const activeWeaponId = readOnly ? (remote.activeWeaponId || 'baby_missile') : this.activeWeaponId;
    const viewPlayer = this.players[viewId] || {};

    if (this.inventoryTitle) {
      this.inventoryTitle.textContent = readOnly
        ? `ИНВЕНТАРЬ — ${viewPlayer.name || 'ИГРОК'} (ПРОСМОТР)`
        : 'ИНВЕНТАРЬ';
    }
    if (this.inventoryHint) {
      this.inventoryHint.textContent = readOnly
        ? 'Действия текущего игрока отображаются в реальном времени'
        : 'Выберите снаряд кликом или клавишей TAB. Снаряжение применяется в свой ход.';
    }

    const shells = Object.entries(inventory).map(([weaponId, count]) => {
      const weapon = weapons[weaponId];
      if (!weapon) return '';

      const countText = weapon.infinite ? '∞' : String(count);
      const isActive = weaponId === activeWeaponId ? 'active' : '';
      const isOutOfStock = !weapon.infinite && !(count > 0) ? 'out-of-stock' : '';

      return `
        <div class="inventory-item ${isActive} ${isOutOfStock}" data-weapon="${weaponId}">
          ${window.WeaponPresentation.weaponIconSvg(weapon.presentation?.icon)}
          <span class="weapon-name">${weapon.name}</span>
          <span class="weapon-count">${countText}</span>
        </div>
      `;
    }).filter(Boolean).join('');

    // Снаряжение: парашют срабатывает сам, щит и ремкомплект применяются кликом
    const gear = Object.entries(items).map(([itemId, count]) => {
      const def = itemDefs[itemId];
      if (!def || !(count > 0)) return '';

      const usable = def.kind !== 'parachute';
      return `
        <div class="inventory-item gear-item ${usable ? 'usable' : ''}" data-item="${itemId}"
             title="${usable ? 'Применить в свой ход' : 'Раскрывается автоматически'}">
          <span class="weapon-name">${def.name}</span>
          <span class="weapon-count">${count}</span>
        </div>
      `;
    }).filter(Boolean).join('');

    const shieldLine = shield > 0
      ? `<div class="inventory-item shield-line">
           <span class="weapon-name">Щит поднят</span>
           <span class="weapon-count">${Math.round(shield)}</span>
         </div>`
      : '';

    this.inventoryGrid.innerHTML = shells + shieldLine + gear;

    this.inventoryGrid.querySelectorAll('.inventory-item[data-weapon]').forEach(item => {
      item.addEventListener('click', () => {
        if (readOnly) return;
        if (item.classList.contains('out-of-stock')) return;
        this.selectWeapon(item.dataset.weapon);
      });
    });

    this.inventoryGrid.querySelectorAll('.inventory-item[data-item]').forEach(item => {
      item.addEventListener('click', () => {
        if (readOnly) return;
        if (!item.classList.contains('usable')) return;
        window.network.useItem(item.dataset.item);
      });
    });

    this.updateActiveWeaponDisplay();
  }

  updateActiveWeaponDisplay() {
    if (!this.activeWeaponEl) return;
    const weaponId = this.getActiveWeapon();
    const weapon = window.WEAPONS?.[weaponId];
    if (!weapon) {
      this.activeWeaponEl.textContent = 'Снаряд не выбран';
      return;
    }
    const count = weapon.infinite ? '∞' : String(this.inventory[weaponId] || 0);
    this.activeWeaponEl.innerHTML =
      `${window.WeaponPresentation.weaponIconSvg(weapon.presentation?.icon)}<span>${escapeHtml(weapon.name)}</span><span class="active-count">×${count}</span>`;
  }

  selectWeapon(weaponId) {
    const weapon = window.WEAPONS?.[weaponId];
    const count = this.inventory[weaponId] || 0;
    if (!weapon || (!weapon.infinite && count <= 0)) return;
    this.activeWeaponId = weaponId;
    window.network.selectWeapon(weaponId);
    this.updateInventoryDisplay();
  }

  cycleWeapon() {
    if (!this.gameContainer.classList.contains('visible') || window.network.isSpectator()) return;
    const available = Object.entries(this.inventory)
      .filter(([weaponId, count]) => count > 0 || window.WEAPONS?.[weaponId]?.infinite)
      .map(([weaponId]) => weaponId);
    if (available.length === 0) return;
    const current = available.indexOf(this.getActiveWeapon());
    const next = available[(current + 1) % available.length];
    this.selectWeapon(next);
    this.showMessage(`Выбрано: ${window.WEAPONS[next].name}`);
  }

  openInventory() {
    if (!this.inventoryModal || window.network.isSpectator()) return;
    this.closeShop({ notify: true });
    this.inventoryViewPlayerId = window.network.playerId;
    this.inventoryReadOnly = false;
    this.inventoryModal.classList.remove('read-only');
    this.inventoryModal.classList.add('visible');
    this.updateInventoryDisplay();
    if (this.currentPlayerId === window.network.playerId) {
      window.network.interfaceAction('inventory', true);
    }
    window.sound?.click();
  }

  closeInventory({ notify = true } = {}) {
    const wasVisible = this.inventoryModal?.classList.contains('visible');
    const wasLocal = !this.inventoryReadOnly;
    this.inventoryModal?.classList.remove('visible');
    this.inventoryModal?.classList.remove('read-only');
    this.inventoryViewPlayerId = null;
    this.inventoryReadOnly = false;
    if (notify && wasVisible && wasLocal && this.currentPlayerId === window.network.playerId) {
      window.network.interfaceAction('inventory', false);
    }
  }

  getActiveWeapon() {
    const weapons = window.WEAPONS || {};
    const active = this.inventory[this.activeWeaponId];
    if (this.activeWeaponId && (active > 0 || weapons[this.activeWeaponId]?.infinite)) {
      return this.activeWeaponId;
    }
    for (const [weaponId, count] of Object.entries(this.inventory)) {
      if (count > 0 || weapons[weaponId]?.infinite) return weaponId;
    }
    return 'baby_missile';
  }

  updatePlayersList() {
    if (!this.playersList) return;

    const myId = window.network.playerId;

    const items = Object.values(this.players).map(p => {
      const isCurrent = p.id === this.currentPlayerId ? 'current' : '';
      const isAlive = p.isAlive ? 'alive' : 'dead';
      const offline = p.connected === false ? 'offline' : '';
      const isBot = p.isBot ? 'bot-item' : '';
      const isMe = p.id === myId ? ' (вы)' : '';
      const color = window.CONSTANTS.PALETTE[p.colorIdx]?.css || '#ffffff';
      // Гость не влияет на рейтинг — помечаем явно
      const guestTag = p.isGuest && !p.isBot ? '<span class="p-guest" title="Играет без аккаунта">гость</span>' : '';

      return `
        <div class="player-item ${isCurrent} ${isAlive} ${offline} ${isBot}">
          <div class="p-color" style="background:${color}"></div>
          <span class="p-name">${escapeHtml(p.name || 'Игрок')}${isMe}${guestTag}</span>
          <span class="player-hp">${p.hp}</span>
          <span class="player-money">$${p.money}</span>
        </div>
      `;
    }).join('');

    this.playersList.innerHTML = items;
    this.updateRoundDisplay();
  }

  updateRoundDisplay() {
    if (this.roundDisplay) {
      this.roundDisplay.textContent = this.round > 0 ? `РАУНД ${this.round}/${this.maxRounds}` : '';
    }
  }

  updateMoneyDisplay() {
    if (this.moneyValue) this.moneyValue.textContent = this.money;
  }

  // Ветер рисуется на игровом поле (GameScene.drawWindIndicator);
  // в сайдбаре он только дублировал информацию и занимал место
  updateWindDisplay() {}

  showMessage(text) {
    if (!this.messageText || !this.messagePanel) return;
    this.messageText.textContent = text;
    this.messagePanel.classList.add('visible');

    if (this.messageTimeout) clearTimeout(this.messageTimeout);
    this.messageTimeout = setTimeout(() => {
      this.messagePanel.classList.remove('visible');
    }, 3000);
  }

  showMatchResults(scores) {
    document.getElementById('match-overlay')?.remove();

    const overlay = document.createElement('div');
    overlay.id = 'match-overlay';
    overlay.className = 'visible';

    overlay.innerHTML = `
      <div id="match-results">
        <h1>МАТЧ ЗАВЕРШЕН</h1>
        ${scores.map(s => {
          const tag = s.isBot ? ' [бот]' : (s.isGuest ? ' [гость]' : '');
          return `
            <div class="stat-row ${s.won ? 'winner-highlight' : ''}">
              <span>${s.place || '-'}. ${escapeHtml(s.name)}${tag}</span>
              <span>Раундов: ${s.roundWins || 0}</span>
              <span>Убийств: ${s.kills}</span>
              <span>$${s.totalEarned}</span>
            </div>
          `;
        }).join('')}
      </div>
    `;

    document.body.appendChild(overlay);
  }
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = String(text);
  return div.innerHTML;
}

window.UIScene = UIScene;
