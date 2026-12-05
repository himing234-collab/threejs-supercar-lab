// 电影相机 V2.0 · Camera Director Studio（按 C 开合）
//
// 一个能真正改镜头的调试台，不是读数面板：
//  · 左侧列出全部镜头，点一下就从当前机位飞过去（走的是同一条 rig 管线）
//  · 关键帧表格显示每一帧的时间 / 机位 / 注视点 / 焦距，正在接近的那一帧高亮
//  · 路径以 THREE.Line 画在场景里，关键帧打点 —— 可以直接看出"会不会穿车"
//  · JSON 区可以整体导出/导入镜头库，覆盖写 localStorage；刷新后仍然生效
//
// 之所以把镜头库做成纯数据（数组 + 字符串动作），就是为了这一块能成立。

import * as THREE from 'three';
import { SHOT_LIBRARY, SHOT_ORDER, applyOverrides, loadOverrides, serializeShots } from './shots.js';
import { buildTrack } from './spline.js';

const fmt = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : '—');
const vec = (a) => `${fmt(a[0])}, ${fmt(a[1])}, ${fmt(a[2])}`;

export function createCameraStudio({ studio, director, playShot, onReplayOpening }) {
  let root = null;
  let open = false;
  let selected = 'headlightR';
  let debugGroup = null;
  let line = null;
  let dots = [];
  let lastPaint = 0;

  function ensureDom() {
    if (root) return root;
    root = document.createElement('aside');
    root.className = 'camera-studio';
    root.id = 'camera-studio';
    root.hidden = true;
    root.innerHTML = `
      <div class="cs-head">
        <div><b>CAMERA DIRECTOR</b><span>SHOT LIBRARY / RIG / LIGHTING CUES</span></div>
        <button id="cs-close" title="关闭 (C)">×</button>
      </div>
      <div class="cs-body">
        <div class="cs-sec">
          <h4>SHOTS <i id="cs-count"></i></h4>
          <div class="cs-grid" id="cs-shots"></div>
        </div>
        <div class="cs-sec">
          <h4>LIVE <i id="cs-mode">IDLE</i></h4>
          <div class="cs-read" id="cs-read"></div>
        </div>
        <div class="cs-sec">
          <h4>KEYFRAMES <i id="cs-shot-name"></i></h4>
          <table class="cs-keys"><thead><tr><th>T</th><th>POSITION</th><th>TARGET</th><th>FOV</th></tr></thead><tbody id="cs-keys"></tbody></table>
        </div>
        <div class="cs-sec">
          <h4>PATH <i id="cs-path"></i></h4>
          <div class="cs-actions">
            <button id="cs-play">播放</button>
            <button id="cs-opening">重播开场</button>
            <button id="cs-stop">停止 / 交还</button>
            <button id="cs-path-toggle">显示路径</button>
          </div>
        </div>
        <div class="cs-sec">
          <h4>CONFIG <i>JSON</i></h4>
          <textarea class="cs-json" id="cs-json" spellcheck="false"></textarea>
          <div class="cs-actions" style="margin-top:6px">
            <button id="cs-export">导出当前</button>
            <button id="cs-import">导入并应用</button>
            <button id="cs-reset">清除覆盖</button>
          </div>
        </div>
      </div>
      <div class="cs-foot"><span>DRAG 交还控制权</span><b id="cs-fps">—</b></div>
    `;
    document.body.appendChild(root);

    root.querySelector('#cs-close').addEventListener('click', () => api.close());
    root.querySelector('#cs-play').addEventListener('click', () => playShot(selected));
    root.querySelector('#cs-opening').addEventListener('click', () => onReplayOpening?.());
    root.querySelector('#cs-stop').addEventListener('click', () => studio.rig.release());
    root.querySelector('#cs-path-toggle').addEventListener('click', () => togglePath());
    root.querySelector('#cs-export').addEventListener('click', exportJson);
    root.querySelector('#cs-import').addEventListener('click', importJson);
    root.querySelector('#cs-reset').addEventListener('click', resetOverrides);

    const grid = root.querySelector('#cs-shots');
    SHOT_ORDER.forEach((id) => {
      const shot = SHOT_LIBRARY[id];
      if (!shot) return;
      const b = document.createElement('button');
      b.dataset.shot = id;
      b.title = `${id} · ${fmt(shot.duration)}s`;
      b.textContent = shot.cn || id;
      b.addEventListener('click', () => { selected = id; paint(); playShot(id); });
      grid.appendChild(b);
    });
    root.querySelector('#cs-count').textContent = `${SHOT_ORDER.length}`;
    // 预载一次存储里的覆盖，方便直接对照
    const stored = loadOverrides();
    if (stored) root.querySelector('#cs-json').value = JSON.stringify(stored, null, 2);
    return root;
  }

  function paint() {
    ensureDom();
    const shot = SHOT_LIBRARY[selected];
    root.querySelectorAll('#cs-shots button').forEach((b) => {
      b.classList.toggle('on', b.dataset.shot === selected);
    });
    root.querySelector('#cs-shot-name').textContent = selected;
    const body = root.querySelector('#cs-keys');
    body.innerHTML = '';
    const rig = studio.rig;
    const t = rig.time();
    const elapsedKeys = (shot?.keys || photo()).map((k) => k.t + (rig.isActive() ? rig.lead() : 0));
    (shot?.keys || []).forEach((k, i) => {
      const tr = document.createElement('tr');
      if (rig.isActive() && Math.abs(rig.time() - elapsedKeys[i]) < 0.12) tr.className = 'is-now';
      tr.innerHTML = `<td>${fmt(k.t)}</td><td>${vec(k.pos)}</td><td>${vec(k.target)}</td><td>${fmt(k.fov, 1)}</td>`;
      body.appendChild(tr);
    });
    root.querySelector('#cs-json').placeholder = shot ? `${selected} 共 ${shot.keys.length} 帧` : '';
    if (!rig.isActive()) root.querySelector('#cs-json').value = currentJson();
    drawPath(shot);
    paintLive();
  }
  function photo() { return []; }

  function currentJson() {
    try {
      const parsed = JSON.parse(root.querySelector('#cs-json').value || '{}');
      if (Object.keys(parsed).length) return root.querySelector('#cs-json').value;
    } catch { /* 用户正在编辑，别覆盖 */ }
    return serializeShots([selected]);
  }

  function paintLive() {
    if (!root) return;
    const rig = studio.rig;
    const cam = studio.camera;
    const m = rig.metrics();
    const rows = [
      ['SHOT', rig.label() || director.state().shot || '—', rig.isActive()],
      ['TIME', rig.isActive() ? `${fmt(rig.time())} / ${fmt(rig.duration())} s` : '—'],
      ['POSITION', vec(cam.position.toArray())],
      ['TARGET', vec(studio.controls.target.toArray())],
      ['FOV', `${fmt(cam.fov, 1)}°`],
      ['SPEED', `${fmt(rig.speed(), 2)} m/s`],
      ['COVERAGE', m.coverage ? `${fmt(m.coverage * 100, 0)}%` : '—'],
      ['DOLLY', m.dolly ? `×${fmt(m.dolly, 2)}` : '—'],
      ['CONTROLS', studio.controls.enabled ? 'USER' : 'DIRECTOR'],
      ['CALLS', String(studio.renderer.info.render.calls)],
    ];
    root.querySelector('#cs-read').innerHTML = rows
      .map(([k, v, hot]) => `<span>${k}</span><b class="${hot ? 'hot' : ''}">${v}</b>`).join('');
    root.querySelector('#cs-mode').textContent = rig.isActive() ? 'PLAYING' : 'HOLD';
    root.querySelector('#cs-fps').textContent = document.getElementById('fps-counter')?.textContent || '—';
  }

  function ensureDebugGroup() {
    if (debugGroup) return debugGroup;
    debugGroup = new THREE.Group();
    debugGroup.name = '__camera_studio';
    debugGroup.visible = false;
    studio.scene.add(debugGroup);
    return debugGroup;
  }

  function drawPath(shot) {
    const group = ensureDebugGroup();
    if (line) { group.remove(line); line.geometry.dispose(); line.material.dispose(); line = null; }
    dots.forEach((d) => { group.remove(d); d.geometry.dispose(); d.material.dispose(); });
    dots = [];
    if (!shot) return;
    const track = buildTrack(shot.keys.map((k) => ({ ...k })));
    const pts = track.polyline(120);
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xff5560, transparent: true, opacity: 0.85 }));
    line.frustumCulled = false;
    group.add(line);
    // 关键帧打点 + 从机位到注视点的短线（看清这帧在拍哪儿）
    shot.keys.forEach((k, i) => {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(i === 0 ? 0.055 : 0.035, 10, 8),
        new THREE.MeshBasicMaterial({ color: i === 0 ? 0xffd166 : 0x9fd8ff })
      );
      dot.position.set(...k.pos);
      group.add(dot);
      dots.push(dot);
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(...k.pos), new THREE.Vector3(...k.target),
      ]);
      const seg = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x5f7f96, transparent: true, opacity: 0.45 }));
      seg.frustumCulled = false;
      group.add(seg);
      dots.push(seg);
    });
    group.visible = group.userData.show === true;
    root.querySelector('#cs-path').textContent = `${pts.length} pts`;
  }

  function togglePath() {
    const group = ensureDebugGroup();
    group.userData.show = !group.userData.show;
    group.visible = group.userData.show;
    root.querySelector('#cs-path-toggle').classList.toggle('on', group.visible);
    root.querySelector('#cs-path-toggle').textContent = group.visible ? '隐藏路径' : '显示路径';
  }

  function exportJson() {
    const text = serializeShots();
    root.querySelector('#cs-json').value = text;
    try { localStorage.setItem('f8.cinema.shots', text); } catch { /* 隐私模式 */ }
    root.querySelector('#cs-path').textContent = 'saved';
  }

  function importJson() {
    try {
      const parsed = JSON.parse(root.querySelector('#cs-json').value);
      const n = applyOverrides(parsed);
      try { localStorage.setItem('f8.cinema.shots', JSON.stringify(parsed)); } catch { /* 隐私模式 */ }
      selected = Object.keys(parsed)[0] || selected;
      paint();
      playShot(selected);
      root.querySelector('#cs-path').textContent = `${n} applied`;
    } catch (error) {
      root.querySelector('#cs-path').textContent = 'JSON 错误';
    }
  }

  function resetOverrides() {
    try { localStorage.removeItem('f8.cinema.shots'); } catch { /* 忽略 */ }
    root.querySelector('#cs-path').textContent = 'cleared · 刷新后回到源码值';
  }

  const api = {
    open() {
      ensureDom();
      root.hidden = false;
      open = true;
      paint();
      return true;
    },
    close() {
      if (!root) return false;
      root.hidden = true;
      open = false;
      const group = ensureDebugGroup();
      group.userData.show = false;
      group.visible = false;
      return false;
    },
    toggle() { return open ? api.close() : api.open(); },
    isOpen: () => open,
    /** 每帧调用：只在打开时刷新读数，开销可以忽略 */
    update(now) {
      if (!open) return;
      if (now - lastPaint < 120) return;
      lastPaint = now;
      paintLive();
      if (studio.rig.isActive()) {
        const rows = root.querySelectorAll('#cs-keys tr');
        const lead = studio.rig.lead();
        const shot = SHOT_LIBRARY[selected];
        (shot?.keys || []).forEach((k, i) => {
          rows[i]?.classList.toggle('is-now', Math.abs(studio.rig.time() - (k.t + lead)) < 0.14);
        });
      }
    },
    select(id) { selected = id; paint(); },
  };
  return api;
}
