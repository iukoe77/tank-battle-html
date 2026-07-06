/**
 * HTML5 坦克大战
 * 操作：WASD/方向键移动，空格/J射击，P暂停，R重新开始
 */

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
const livesEl = document.getElementById('lives');
const levelEl = document.getElementById('level');
const messageEl = document.getElementById('message');

// 游戏常量
const TILE_SIZE = 24;
const COLS = 26;
const ROWS = 26;
const CANVAS_SIZE = TILE_SIZE * COLS; // 624

const DIRECTION = {
    UP: 0,
    RIGHT: 1,
    DOWN: 2,
    LEFT: 3
};

const DIRS = [
    { x: 0, y: -1 },  // UP
    { x: 1, y: 0 },   // RIGHT
    { x: 0, y: 1 },   // DOWN
    { x: -1, y: 0 }   // LEFT
];

const TILE = {
    EMPTY: 0,
    BRICK: 1,
    STEEL: 2,
    GRASS: 3,
    WATER: 4,
    EAGLE: 5,
    PLAYER_SPAWN: 6,
    ENEMY_SPAWN: 7
};

// 关卡地图 (26x26)
const LEVELS = [
    [
        "00000000000000000000000000",
        "01100111001110011100110000",
        "01100111001110011100110000",
        "00000000000000000000000000",
        "00110011122211133001100000",
        "00110011122211133001100000",
        "00000000000000000000000000",
        "00011100110011001110000000",
        "00011100110011001110000000",
        "00000000000000000000000000",
        "00001100011110001100000000",
        "00001100011110001100000000",
        "00000000000000000000000000",
        "00110011000000110110000000",
        "00110011000000110110000000",
        "00000000001100000000000000",
        "22222222001100022222222000",
        "00000000001100000000000000",
        "00110000000000000001100000",
        "00110000011110000001100000",
        "00000000015510000000000000",
        "00001100015510001100000000",
        "00001100000000001100000000",
        "00000000000000000000000000",
        "00000000000600000000000000",
        "00000000000000000000000000"
    ]
];

// 游戏状态
let game = {
    state: 'playing', // playing, paused, gameover, victory
    score: 0,
    lives: 3,
    level: 1,
    map: [],
    player: null,
    enemies: [],
    bullets: [],
    explosions: [],
    enemySpawnTimer: 0,
    enemySpawnInterval: 180,
    maxEnemiesOnScreen: 4,
    enemiesToSpawn: 12,
    enemiesSpawned: 0,
    enemiesKilled: 0,
    frame: 0,
    keys: {}
};

// 工具函数
function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
}

function rectIntersect(a, b) {
    return a.x < b.x + b.width &&
           a.x + a.width > b.x &&
           a.y < b.y + b.height &&
           a.y + a.height > b.y;
}

function getGridRect(col, row) {
    return { x: col * TILE_SIZE, y: row * TILE_SIZE, width: TILE_SIZE, height: TILE_SIZE };
}

// 子弹类
class Bullet {
    constructor(x, y, direction, owner, speed = 6) {
        this.x = x;
        this.y = y;
        this.direction = direction;
        this.owner = owner; // 'player' 或 'enemy'
        this.speed = speed;
        this.width = 6;
        this.height = 6;
        this.active = true;
    }

    update() {
        const dir = DIRS[this.direction];
        this.x += dir.x * this.speed;
        this.y += dir.y * this.speed;

        // 出界销毁
        if (this.x < 0 || this.x > CANVAS_SIZE || this.y < 0 || this.y > CANVAS_SIZE) {
            this.active = false;
            return;
        }

        this.checkCollisions();
    }

    checkCollisions() {
        const bulletRect = { x: this.x, y: this.y, width: this.width, height: this.height };

        // 与地图碰撞
        for (let row = 0; row < ROWS; row++) {
            for (let col = 0; col < COLS; col++) {
                const tile = game.map[row][col];
                if (tile === TILE.EMPTY || tile === TILE.GRASS) continue;

                const tileRect = getGridRect(col, row);
                if (rectIntersect(bulletRect, tileRect)) {
                    if (tile === TILE.BRICK) {
                        game.map[row][col] = TILE.EMPTY;
                        createExplosion(col * TILE_SIZE + TILE_SIZE / 2, row * TILE_SIZE + TILE_SIZE / 2, 'small');
                    } else if (tile === TILE.EAGLE) {
                        game.map[row][col] = TILE.EMPTY;
                        createExplosion(col * TILE_SIZE + TILE_SIZE / 2, row * TILE_SIZE + TILE_SIZE / 2, 'large');
                        gameOver(false);
                    } else if (tile === TILE.STEEL) {
                        createExplosion(this.x, this.y, 'small');
                    }
                    this.active = false;
                    return;
                }
            }
        }

        // 与坦克碰撞
        const tanks = [game.player, ...game.enemies];
        for (const tank of tanks) {
            if (!tank || !tank.alive) continue;
            if (this.owner === 'player' && tank === game.player) continue;
            if (this.owner === 'enemy' && tank !== game.player) continue;

            if (rectIntersect(bulletRect, tank.getRect())) {
                this.active = false;
                if (tank === game.player) {
                    tank.hit();
                } else {
                    tank.destroy();
                    game.score += 100;
                    updateHUD();
                }
                return;
            }
        }

        // 子弹互相抵消
        for (const other of game.bullets) {
            if (other === this || !other.active) continue;
            if (rectIntersect(bulletRect, { x: other.x, y: other.y, width: other.width, height: other.height })) {
                this.active = false;
                other.active = false;
                return;
            }
        }
    }

    draw() {
        ctx.fillStyle = this.owner === 'player' ? '#ffcc00' : '#ff5555';
        ctx.fillRect(this.x, this.y, this.width, this.height);
    }
}

// 坦克基类
class Tank {
    constructor(x, y, direction, color, speed = 2) {
        this.x = x;
        this.y = y;
        this.width = TILE_SIZE * 2 - 4;
        this.height = TILE_SIZE * 2 - 4;
        this.direction = direction;
        this.color = color;
        this.speed = speed;
        this.alive = true;
        this.blinkTimer = 0;
        this.shootCooldown = 0;
        this.maxBullets = 1;
    }

    getRect() {
        return { x: this.x, y: this.y, width: this.width, height: this.height };
    }

    canMove(newX, newY) {
        const rect = { x: newX, y: newY, width: this.width, height: this.height };

        // 边界
        if (newX < 0 || newX + this.width > CANVAS_SIZE || newY < 0 || newY + this.height > CANVAS_SIZE) {
            return false;
        }

        // 地图碰撞
        const startCol = Math.floor(newX / TILE_SIZE);
        const endCol = Math.floor((newX + this.width - 1) / TILE_SIZE);
        const startRow = Math.floor(newY / TILE_SIZE);
        const endRow = Math.floor((newY + this.height - 1) / TILE_SIZE);

        for (let row = startRow; row <= endRow; row++) {
            for (let col = startCol; col <= endCol; col++) {
                const tile = game.map[row]?.[col];
                if (tile === TILE.BRICK || tile === TILE.STEEL || tile === TILE.WATER || tile === TILE.EAGLE) {
                    return false;
                }
            }
        }

        // 与其他坦克碰撞
        const tanks = [game.player, ...game.enemies];
        for (const tank of tanks) {
            if (!tank || !tank.alive || tank === this) continue;
            if (rectIntersect(rect, tank.getRect())) return false;
        }

        return true;
    }

    move(direction) {
        this.direction = direction;
        const dir = DIRS[direction];
        const newX = this.x + dir.x * this.speed;
        const newY = this.y + dir.y * this.speed;

        if (this.canMove(newX, newY)) {
            this.x = newX;
            this.y = newY;
        }
    }

    shoot() {
        if (this.shootCooldown > 0) return;

        const myBullets = game.bullets.filter(b => b.owner === (this === game.player ? 'player' : 'enemy'));
        if (myBullets.length >= this.maxBullets) return;

        let bx = this.x + this.width / 2 - 3;
        let by = this.y + this.height / 2 - 3;

        const dir = DIRS[this.direction];
        const offset = TILE_SIZE;
        bx += dir.x * offset;
        by += dir.y * offset;

        game.bullets.push(new Bullet(bx, by, this.direction, this === game.player ? 'player' : 'enemy'));
        this.shootCooldown = 30;
    }

    update() {
        if (this.shootCooldown > 0) this.shootCooldown--;
        if (this.blinkTimer > 0) this.blinkTimer--;
    }

    draw() {
        if (this.blinkTimer > 0 && Math.floor(game.frame / 4) % 2 === 0) return;

        ctx.save();
        ctx.translate(this.x + this.width / 2, this.y + this.height / 2);
        ctx.rotate(this.direction * Math.PI / 2);
        ctx.translate(-this.width / 2, -this.height / 2);

        // 履带
        ctx.fillStyle = '#555';
        ctx.fillRect(0, 0, 6, this.height);
        ctx.fillRect(this.width - 6, 0, 6, this.height);

        // 车身
        ctx.fillStyle = this.color;
        ctx.fillRect(8, 4, this.width - 16, this.height - 8);

        // 炮塔
        ctx.fillStyle = this.color === '#00ff88' ? '#00cc6a' : '#cc4444';
        ctx.fillRect(this.width / 2 - 8, this.height / 2 - 8, 16, 16);

        // 炮管
        ctx.fillStyle = '#333';
        ctx.fillRect(this.width / 2 - 3, 0, 6, this.height / 2);

        ctx.restore();
    }

    hit() {
        if (this.blinkTimer > 0) return;
        this.alive = false;
        createExplosion(this.x + this.width / 2, this.y + this.height / 2, 'large');
    }
}

// 玩家坦克
class PlayerTank extends Tank {
    constructor(x, y) {
        super(x, y, DIRECTION.UP, '#00ff88', 2.5);
        this.respawnTimer = 0;
    }

    respawn() {
        this.alive = true;
        this.blinkTimer = 120;
        this.x = 12 * TILE_SIZE + 2;
        this.y = 24 * TILE_SIZE + 2;
        this.direction = DIRECTION.UP;
        this.shootCooldown = 0;
    }

    hit() {
        super.hit();
        game.lives--;
        updateHUD();

        if (game.lives > 0) {
            setTimeout(() => {
                if (game.state === 'playing') {
                    this.respawn();
                }
            }, 1000);
        } else {
            gameOver(false);
        }
    }
}

// 敌人坦克
class EnemyTank extends Tank {
    constructor(x, y) {
        super(x, y, DIRECTION.DOWN, '#ff6666', 1.5 + game.level * 0.2);
        this.moveTimer = 0;
        this.moveDuration = 60;
        this.aiTimer = 0;
    }

    updateAI() {
        this.aiTimer++;

        // 随机转向
        if (this.aiTimer % 60 === 0 || this.moveTimer >= this.moveDuration) {
            this.direction = Math.floor(Math.random() * 4);
            this.moveTimer = 0;
            this.moveDuration = 30 + Math.floor(Math.random() * 90);
        }

        // 尝试移动
        const oldX = this.x;
        const oldY = this.y;
        this.move(this.direction);

        // 如果撞墙，随机换一个方向
        if (this.x === oldX && this.y === oldY) {
            this.direction = Math.floor(Math.random() * 4);
        }

        this.moveTimer++;

        // 尝试射击
        if (this.aiTimer % 40 === 0 && Math.random() < 0.5) {
            this.shoot();
        }
    }

    destroy() {
        this.alive = false;
        game.enemiesKilled++;
        if (game.enemiesKilled >= game.enemiesToSpawn) {
            victory();
        }
    }
}

// 爆炸效果
class Explosion {
    constructor(x, y, size) {
        this.x = x;
        this.y = y;
        this.size = size === 'large' ? 50 : 24;
        this.life = size === 'large' ? 24 : 12;
        this.maxLife = this.life;
    }

    update() {
        this.life--;
    }

    draw() {
        const progress = 1 - this.life / this.maxLife;
        const radius = this.size * (0.2 + 0.8 * Math.sin(progress * Math.PI));
        const alpha = 1 - progress;

        ctx.beginPath();
        ctx.arc(this.x, this.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, ${Math.floor(150 * (1 - progress))}, 0, ${alpha})`;
        ctx.fill();
    }
}

function createExplosion(x, y, size) {
    game.explosions.push(new Explosion(x, y, size));
}

// 初始化关卡
function initLevel(levelIndex) {
    const levelData = LEVELS[(levelIndex - 1) % LEVELS.length];
    game.map = [];

    for (let row = 0; row < ROWS; row++) {
        const rowArr = [];
        for (let col = 0; col < COLS; col++) {
            const ch = levelData[row][col];
            rowArr.push(parseInt(ch, 10));
        }
        game.map.push(rowArr);
    }

    game.player = new PlayerTank(12 * TILE_SIZE + 2, 24 * TILE_SIZE + 2);
    game.enemies = [];
    game.bullets = [];
    game.explosions = [];
    game.enemiesSpawned = 0;
    game.enemiesKilled = 0;
    game.enemiesToSpawn = 10 + levelIndex * 2;
    game.enemySpawnTimer = 0;
    game.frame = 0;
    game.state = 'playing';

    updateHUD();
    hideMessage();
}

// 刷新 HUD
function updateHUD() {
    scoreEl.textContent = game.score;
    livesEl.textContent = game.lives;
    levelEl.textContent = game.level;
}

// 生成敌人
function spawnEnemy() {
    const spawnPoints = [
        { x: 0, y: 0 },
        { x: 12 * TILE_SIZE, y: 0 },
        { x: 24 * TILE_SIZE, y: 0 }
    ];
    const point = spawnPoints[Math.floor(Math.random() * spawnPoints.length)];

    // 检查出生点是否被占用
    const tempTank = new EnemyTank(point.x + 2, point.y + 2);
    let blocked = false;
    for (const enemy of game.enemies) {
        if (enemy.alive && rectIntersect(tempTank.getRect(), enemy.getRect())) {
            blocked = true;
            break;
        }
    }
    if (!blocked && game.player && game.player.alive && rectIntersect(tempTank.getRect(), game.player.getRect())) {
        blocked = true;
    }

    if (!blocked) {
        game.enemies.push(tempTank);
        game.enemiesSpawned++;
    }
}

// 处理输入
function handleInput() {
    if (!game.player || !game.player.alive) return;

    if (game.keys['w'] || game.keys['arrowup']) {
        game.player.move(DIRECTION.UP);
    } else if (game.keys['s'] || game.keys['arrowdown']) {
        game.player.move(DIRECTION.DOWN);
    } else if (game.keys['a'] || game.keys['arrowleft']) {
        game.player.move(DIRECTION.LEFT);
    } else if (game.keys['d'] || game.keys['arrowright']) {
        game.player.move(DIRECTION.RIGHT);
    }

    if (game.keys[' '] || game.keys['j']) {
        game.player.shoot();
        game.keys[' '] = false;
        game.keys['j'] = false;
    }
}

// 绘制地图
function drawMap() {
    for (let row = 0; row < ROWS; row++) {
        for (let col = 0; col < COLS; col++) {
            const tile = game.map[row][col];
            const x = col * TILE_SIZE;
            const y = row * TILE_SIZE;

            switch (tile) {
                case TILE.BRICK:
                    ctx.fillStyle = '#cc6633';
                    ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
                    ctx.strokeStyle = '#8b4513';
                    ctx.strokeRect(x, y, TILE_SIZE, TILE_SIZE);
                    ctx.beginPath();
                    ctx.moveTo(x, y);
                    ctx.lineTo(x + TILE_SIZE, y + TILE_SIZE);
                    ctx.stroke();
                    break;
                case TILE.STEEL:
                    ctx.fillStyle = '#888';
                    ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
                    ctx.strokeStyle = '#555';
                    ctx.strokeRect(x + 2, y + 2, TILE_SIZE - 4, TILE_SIZE - 4);
                    break;
                case TILE.GRASS:
                    ctx.fillStyle = 'rgba(0, 160, 0, 0.5)';
                    ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
                    break;
                case TILE.WATER:
                    ctx.fillStyle = '#3366cc';
                    ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
                    break;
                case TILE.EAGLE:
                    ctx.fillStyle = '#ffcc00';
                    ctx.fillRect(x + 2, y + 2, TILE_SIZE - 4, TILE_SIZE - 4);
                    ctx.strokeStyle = '#ff8800';
                    ctx.lineWidth = 2;
                    ctx.strokeRect(x + 4, y + 4, TILE_SIZE - 8, TILE_SIZE - 8);
                    ctx.lineWidth = 1;
                    break;
            }
        }
    }
}

// 游戏主循环
function gameLoop() {
    if (game.state === 'playing') {
        game.frame++;

        handleInput();

        // 生成敌人
        if (game.enemiesSpawned < game.enemiesToSpawn &&
            game.enemies.filter(e => e.alive).length < game.maxEnemiesOnScreen) {
            game.enemySpawnTimer++;
            if (game.enemySpawnTimer >= game.enemySpawnInterval) {
                spawnEnemy();
                game.enemySpawnTimer = 0;
            }
        }

        // 更新坦克
        if (game.player) game.player.update();
        game.enemies.forEach(enemy => {
            enemy.update();
            enemy.updateAI();
        });

        // 更新子弹
        game.bullets.forEach(b => b.update());
        game.bullets = game.bullets.filter(b => b.active);

        // 更新爆炸
        game.explosions.forEach(e => e.update());
        game.explosions = game.explosions.filter(e => e.life > 0);
    }

    // 绘制
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawMap();

    if (game.player) game.player.draw();
    game.enemies.forEach(enemy => enemy.draw());
    game.bullets.forEach(b => b.draw());
    game.explosions.forEach(e => e.draw());

    requestAnimationFrame(gameLoop);
}

// 显示消息
function showMessage(title, subtext, showButton = true) {
    messageEl.innerHTML = `
        <div>${title}</div>
        ${subtext ? `<div style="font-size: 1rem; color: #ccc; margin-top: 8px;">${subtext}</div>` : ''}
        ${showButton ? '<button id="restartBtn">重新开始</button>' : ''}
    `;
    messageEl.classList.remove('hidden');

    const btn = document.getElementById('restartBtn');
    if (btn) {
        btn.addEventListener('click', () => restartGame());
    }
}

function hideMessage() {
    messageEl.classList.add('hidden');
}

// 游戏结束
function gameOver(victory) {
    game.state = victory ? 'victory' : 'gameover';
    if (victory) {
        showMessage('🎉 胜利！', `最终得分: ${game.score}`);
    } else {
        showMessage('💥 游戏结束', `最终得分: ${game.score}`);
    }
}

// 过关
function victory() {
    game.state = 'victory';
    showMessage('🎉 关卡完成！', `得分: ${game.score}，即将进入下一关...`, false);
    setTimeout(() => {
        game.level++;
        initLevel(game.level);
    }, 2500);
}

// 重新开始
function restartGame() {
    game.score = 0;
    game.lives = 3;
    game.level = 1;
    initLevel(1);
}

// 键盘事件
window.addEventListener('keydown', (e) => {
    game.keys[e.key.toLowerCase()] = true;

    if (e.key.toLowerCase() === 'p') {
        if (game.state === 'playing') {
            game.state = 'paused';
            showMessage('⏸ 暂停中', '按 P 继续', false);
        } else if (game.state === 'paused') {
            game.state = 'playing';
            hideMessage();
        }
    }

    if (e.key.toLowerCase() === 'r') {
        restartGame();
    }
});

window.addEventListener('keyup', (e) => {
    game.keys[e.key.toLowerCase()] = false;
});

// 启动游戏
initLevel(1);
requestAnimationFrame(gameLoop);
