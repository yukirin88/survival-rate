// 状態
const img = { surface: null };
const ctxs = {};
const angles = {
  outer: {
    center: null,
    points: [], // 中心以外の点群（最大15点：端点2つ必須+中間点13つ任意）
    theta: null,
    minor: true,
    endPointsSet: false // 端点が設定済みかのフラグ
  },
  inner: {
    center: null,
    points: [], // 中心以外の点群（最大15点：端点2つ必須+中間点13つ任意）
    theta: null,
    minor: true,
    endPointsSet: false // 端点が設定済みかのフラグ
  }
};

// 断面形状計測用の状態（30点対応・順序なし）
const profilePoints = {
  points: [], // 最大30点の配列（順序関係なし）
  colors: [
    '#e74c3c', '#c0392b', '#3498db', '#8e44ad', '#9b59b6', '#f39c12',
    '#2ecc71', '#e67e22', '#16a085', '#d35400', '#8e44ad', '#2980b9',
    '#c70025', '#ff6b35', '#004d40', '#795548', '#607d8b', '#ffc107',
    '#009688', '#4caf50', '#ffeb3b', '#ff9800', '#673ab7', '#3f51b5',
    '#2196f3', '#00bcd4', '#cddc39', '#8bc34a', '#ffc107', '#ff5722'
  ]
};

let scale = 1, offset = { x:0, y:0 };
let dynamicCrossCenter = null;
let originalCrossCenter = null;

// スワイプ操作用の状態
let swipeMode = false;
let swipeStartPos = null;
let initialCrossPos = null;

// タップ判定（長押し防止用）
let mouseDownTime = 0;
let tapStartTime = 0;
let tapPossible = true;

// ピンチズーム用の状態
let pinchStartDistance = 0;
let pinchStartScale = 1;
let pinchMode = false;
let lastTouchDistance = 0;

// 画像読み込み
function setupSurface() {
  const file = document.getElementById('surface-input');
  const canvas = document.getElementById('surface-canvas');
  ctxs.surface = canvas.getContext('2d');
  img.surface = new Image();

  file.addEventListener('change', e => {
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = ev => {
      img.surface.onload = () => {
        const ratio = img.surface.width / img.surface.height;
        canvas.width = 360;
        canvas.height = Math.round(canvas.width / ratio);
        
        scale = 1;
        offset = {x:0, y:0};
        dynamicCrossCenter = { x: canvas.width / 2, y: canvas.height / 2 };
        originalCrossCenter = { x: canvas.width / 2, y: canvas.height / 2 };
        
        resetAllMeasurements();
        redraw();
      };
      img.surface.src = ev.target.result;
    };
    reader.readAsDataURL(f);
  });
}

// 座標変換
function getCanvasPos(canvas, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const x = ((clientX - rect.left) * scaleX - offset.x) / scale;
  const y = ((clientY - rect.top) * scaleY - offset.y) / scale;
  return { x, y };
}

// 2点間の距離を計算
function getDistance(touch1, touch2) {
  const dx = touch1.clientX - touch2.clientX;
  const dy = touch1.clientY - touch2.clientY;
  return Math.sqrt(dx * dx + dy * dy);
}

// 多点を使った角度計算（端点ベース）
function calculateMultiPointAngle(center, points, isMinor) {
  if (points.length < 2) return null;
  
  // 端点（最初と最後）を基準に角度計算
  const startPoint = points[0];
  const endPoint = points[points.length - 1];
  
  const v1x = startPoint.x - center.x, v1y = startPoint.y - center.y;
  const v2x = endPoint.x - center.x, v2y = endPoint.y - center.y;
  
  let ang1 = Math.atan2(v1y, v1x);
  let ang2 = Math.atan2(v2y, v2x);
  
  if (ang1 < 0) ang1 += 2 * Math.PI;
  if (ang2 < 0) ang2 += 2 * Math.PI;
  
  let diff = Math.abs(ang2 - ang1);
  if (diff > Math.PI) diff = 2 * Math.PI - diff;
  
  let theta = diff * 180 / Math.PI;
  if (!isMinor) theta = 360 - theta;
  
  return theta;
}

// 十字操作モード取得
function getCrossMode() {
  const checked = document.querySelector('input[name="cross-mode"]:checked');
  return checked ? checked.value : 'swipe';
}

// 選択モード取得
function currentMode() {
  const checked = document.querySelector('input[name="angle-mode"]:checked');
  return checked ? checked.value : 'outer';
}

// モード変更時の表示切替
function switchMode() {
  const mode = currentMode();
  
  // ヒント表示の切替
  document.getElementById('hint-angle').style.display = (mode === 'profile') ? 'none' : 'block';
  document.getElementById('hint-profile').style.display = (mode === 'profile') ? 'block' : 'none';
  
  // 角度ボックスの表示切替
  document.getElementById('outer-box').style.display = (mode === 'profile') ? 'none' : 'flex';
  document.getElementById('inner-box').style.display = (mode === 'profile') ? 'none' : 'flex';
  document.getElementById('profile-box').style.display = (mode === 'profile') ? 'flex' : 'none';
  
  redraw();
}

// 中心設定
function autoDetectCenter() {
  const canvas = document.getElementById('surface-canvas');
  if (!canvas || !img.surface) return;
  
  if (!dynamicCrossCenter) {
    dynamicCrossCenter = { x: canvas.width / 2, y: canvas.height / 2 };
  }
  
  const mode = currentMode();
  if (mode !== 'profile') {
    angles[mode].center = { x: dynamicCrossCenter.x, y: dynamicCrossCenter.y };
    // 点群はリセットしない（既存の点を保持）
  }
  
  redraw();
}

// 十字リセット
function resetCrossCenter() {
  const canvas = document.getElementById('surface-canvas');
  if (!canvas || !originalCrossCenter) return;
  
  dynamicCrossCenter = { x: originalCrossCenter.x, y: originalCrossCenter.y };
  redraw();
}

// 角度リセット
function resetAngle(type) {
  angles[type] = {
    center: null,
    points: [],
    theta: null,
    minor: true,
    endPointsSet: false
  };
  document.getElementById(`theta-${type}`).textContent = '-';
  document.getElementById(`theta_${type}_input`).value = '';
  document.getElementById(`minor-${type}`).checked = true;
  updateArcPointsDisplay(type);
  redraw();
}

// 弧点のUndo機能
function undoArcPoint(type) {
  const st = angles[type];
  if (st.points.length > 0) {
    st.points.pop();
    
    // 端点が2つ未満になったら endPointsSet を false に
    if (st.points.length < 2) {
      st.endPointsSet = false;
    }
    
    // 角度を再計算
    if (st.center && st.points.length >= 2) {
      const minorToggle = document.getElementById(`minor-${type}`);
      const isMinor = minorToggle ? minorToggle.checked : true;
      const theta = calculateMultiPointAngle(st.center, st.points, isMinor);
      st.theta = theta;
      st.minor = isMinor;
      
      document.getElementById(`theta-${type}`).textContent = theta ? theta.toFixed(1) : '-';
      document.getElementById(`theta_${type}_input`).value = theta ? theta.toFixed(3) : '';
    } else {
      st.theta = null;
      document.getElementById(`theta-${type}`).textContent = '-';
      document.getElementById(`theta_${type}_input`).value = '';
    }
    
    updateArcPointsDisplay(type);
    redraw();
  }
}

// 弧点数表示更新
function updateArcPointsDisplay(type) {
  const st = angles[type];
  const countElement = document.getElementById(`${type}-points-count`);
  if (countElement) {
    countElement.textContent = st.points.length;
  }
}

// 断面形状リセット
function resetProfile() {
  profilePoints.points = [];
  updateProfileStatus();
  updateProfileInputs();
  redraw();
}

// 断面形状Undoボタン
function undoProfilePoint() {
  if (profilePoints.points.length > 0) {
    profilePoints.points.pop();
    updateProfileStatus();
    updateProfileInputs();
    redraw();
  }
}

// 全計測リセット
function resetAllMeasurements() {
  resetAngle('outer');
  resetAngle('inner');
  resetProfile();
}

// 断面形状ステータス更新（30点対応・順序なし）
function updateProfileStatus() {
  document.getElementById('profile-count').textContent = profilePoints.points.length;
  
  if (profilePoints.points.length < 30) {
    const nextPointElement = document.getElementById('next-point');
    if (nextPointElement) {
      nextPointElement.textContent = `点${profilePoints.points.length + 1}`;
    }
  } else {
    const nextPointElement = document.getElementById('next-point');
    if (nextPointElement) {
      nextPointElement.textContent = '完了';
    }
  }
}

// 断面形状データを隠しフィールドに設定
function updateProfileInputs() {
  document.getElementById('profile_points_input').value = JSON.stringify(profilePoints.points);
}

window.resetAngle = resetAngle;
window.resetProfile = resetProfile;
window.resetAllMeasurements = resetAllMeasurements;
window.autoDetectCenter = autoDetectCenter;
window.resetCrossCenter = resetCrossCenter;
window.undoProfilePoint = undoProfilePoint;
window.undoArcPoint = undoArcPoint;

// クリック処理（15点弧対応・30点断面形状対応）
function handleTap(pos) {
  const crossMode = getCrossMode();
  const mode = currentMode();
  
  if (mode === 'profile') {
    // 断面形状モード: 最大30点まで追加（順序なし）
    if (profilePoints.points.length < 30) {
      profilePoints.points.push(pos);
      updateProfileStatus();
      updateProfileInputs();
    }
  } else {
    // 角度計測モード（15点対応）
    const st = angles[mode];
    
    if (!st.center) {
      // 中心点設定
      st.center = pos;
      dynamicCrossCenter = { x: pos.x, y: pos.y };
    } else if (st.points.length < 15) {
      // 弧上の点を追加（最大15点まで）
      st.points.push(pos);
      
      // 最初の2点で端点設定完了
      if (st.points.length === 2) {
        st.endPointsSet = true;
      }
      
      // 2点以上あれば角度計算
      if (st.points.length >= 2) {
        const minorToggle = document.getElementById(mode === 'outer' ? 'minor-outer' : 'minor-inner');
        const isMinor = minorToggle ? minorToggle.checked : true;
        const theta = calculateMultiPointAngle(st.center, st.points, isMinor);
        st.theta = theta;
        st.minor = isMinor;
        
        document.getElementById(`theta-${mode}`).textContent = theta.toFixed(1);
        document.getElementById(`theta_${mode}_input`).value = theta.toFixed(3);
      }
      
      updateArcPointsDisplay(mode);
    }
  }
  redraw();
}

// 断面形状描画（30点対応・順序なし版）
function drawProfilePoints(ctx) {
  if (profilePoints.points.length === 0) return;
  
  ctx.save();
  
  // 点を描画（順序なし）
  for (let i = 0; i < profilePoints.points.length; i++) {
    const point = profilePoints.points[i];
    const color = profilePoints.colors[i % profilePoints.colors.length];
    
    // 点を描画
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(point.x, point.y, 6/scale, 0, Math.PI*2);
    ctx.fill();
    
    // 点番号を描画
    ctx.fillStyle = '#000';
    ctx.font = `${12/scale}px Arial`;
    ctx.fillText(`${i+1}`, point.x + 8/scale, point.y - 8/scale);
  }
  
  // 点が3つ以上の場合は凸包で輪郭を描画
  if (profilePoints.points.length >= 3) {
    const hull = convexHull(profilePoints.points);
    
    if (hull.length >= 3) {
      ctx.strokeStyle = '#2c3e50';
      ctx.lineWidth = 2/scale;
      ctx.beginPath();
      
      // 凸包の輪郭を描画
      ctx.moveTo(hull[0].x, hull[0].y);
      for (let i = 1; i < hull.length; i++) {
        ctx.lineTo(hull[i].x, hull[i].y);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
  
  ctx.restore();
}

// 凸包計算（Graham Scan法）
function convexHull(points) {
  if (points.length < 3) return points;
  
  // 点をコピーしてソート
  const sortedPoints = [...points].sort((a, b) => {
    if (a.x === b.x) return a.y - b.y;
    return a.x - b.x;
  });
  
  // 下部凸包を構築
  const lower = [];
  for (const point of sortedPoints) {
    while (lower.length >= 2 && 
           crossProduct(lower[lower.length-2], lower[lower.length-1], point) <= 0) {
      lower.pop();
    }
    lower.push(point);
  }
  
  // 上部凸包を構築
  const upper = [];
  for (let i = sortedPoints.length - 1; i >= 0; i--) {
    const point = sortedPoints[i];
    while (upper.length >= 2 && 
           crossProduct(upper[upper.length-2], upper[upper.length-1], point) <= 0) {
      upper.pop();
    }
    upper.push(point);
  }
  
  // 最後の点を除いて結合
  lower.pop();
  upper.pop();
  
  return lower.concat(upper);
}

// 外積計算
function crossProduct(o, a, b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

// 残存領域ハイライト描画（多点弧対応・修正版：点がある場合のみ描画）
function drawRemainingArea(ctx) {
  const outerSt = angles.outer;
  const innerSt = angles.inner;
  
  // 両方に2点以上の点がある場合のみ描画
  if (!outerSt.center || outerSt.points.length < 2 || 
      !innerSt.center || innerSt.points.length < 2) {
    return;
  }
  
  // 端点を取得
  const outerStart = outerSt.points[0];
  const outerEnd = outerSt.points[outerSt.points.length - 1];
  const innerStart = innerSt.points[0];
  const innerEnd = innerSt.points[innerSt.points.length - 1];
  
  ctx.save();
  ctx.fillStyle = 'rgba(231, 76, 60, 0.4)';
  
  ctx.beginPath();
  ctx.moveTo(outerStart.x, outerStart.y);
  
  const outerRadius = Math.hypot(outerStart.x - outerSt.center.x, outerStart.y - outerSt.center.y);
  const outerAng1 = Math.atan2(outerStart.y - outerSt.center.y, outerStart.x - outerSt.center.x);
  const outerAng2 = Math.atan2(outerEnd.y - outerSt.center.y, outerEnd.x - outerSt.center.x);
  
  let outerAnticw = outerSt.minor ? 
    (((outerAng2 - outerAng1 + Math.PI*2) % (Math.PI*2)) > Math.PI) : 
    (((outerAng2 - outerAng1 + Math.PI*2) % (Math.PI*2)) < Math.PI);
  
  ctx.arc(outerSt.center.x, outerSt.center.y, outerRadius, outerAng1, outerAng2, outerAnticw);
  ctx.lineTo(innerEnd.x, innerEnd.y);
  
  const innerRadius = Math.hypot(innerStart.x - innerSt.center.x, innerStart.y - innerSt.center.y);
  const innerAng1 = Math.atan2(innerEnd.y - innerSt.center.y, innerEnd.x - innerSt.center.x);
  const innerAng2 = Math.atan2(innerStart.y - innerSt.center.y, innerStart.x - innerSt.center.x);
  
  let innerAnticw = !outerAnticw;
  
  ctx.arc(innerSt.center.x, innerSt.center.y, innerRadius, innerAng1, innerAng2, innerAnticw);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  
  // 対角線
  ctx.save();
  ctx.strokeStyle = 'rgba(231, 76, 60, 0.8)';
  ctx.lineWidth = 2 / scale;
  
  ctx.beginPath();
  ctx.moveTo(outerStart.x, outerStart.y);
  ctx.lineTo(innerStart.x, innerStart.y);
  ctx.stroke();
  
  ctx.beginPath();
  ctx.moveTo(outerEnd.x, outerEnd.y);
  ctx.lineTo(innerEnd.x, innerEnd.y);
  ctx.stroke();
  
  ctx.restore();
}

// 描画更新
function redraw() {
  const canvas = document.getElementById('surface-canvas');
  const ctx = ctxs.surface;
  if (!ctx) return;
  
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(offset.x, offset.y);
  ctx.scale(scale, scale);
  
  // 背景画像
  if (img.surface && img.surface.src) {
    ctx.drawImage(img.surface, 0, 0, canvas.width, canvas.height);
  }

  // グリッド表示
  if (document.getElementById('show-grid')?.checked) {
    ctx.strokeStyle = 'rgba(0,0,0,0.2)';
    ctx.lineWidth = 1 / scale;
    const gridSize = 20;
    for (let x = 0; x < canvas.width; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y < canvas.height; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }
  }

  // 十字線表示
  if (document.getElementById('show-crosshair')?.checked && currentMode() !== 'profile') {
    if (!dynamicCrossCenter) {
      dynamicCrossCenter = { x: canvas.width / 2, y: canvas.height / 2 };
    }
    
    ctx.strokeStyle = 'rgba(255,0,0,0.5)';
    ctx.lineWidth = 2 / scale;
    
    ctx.beginPath();
    ctx.moveTo(dynamicCrossCenter.x, 0);
    ctx.lineTo(dynamicCrossCenter.x, canvas.height);
    ctx.moveTo(0, dynamicCrossCenter.y);
    ctx.lineTo(canvas.width, dynamicCrossCenter.y);
    ctx.stroke();
    
    ctx.fillStyle = 'rgba(255,0,0,0.7)';
    ctx.beginPath();
    ctx.arc(dynamicCrossCenter.x, dynamicCrossCenter.y, 3/scale, 0, Math.PI*2);
    ctx.fill();
  }

  const mode = currentMode();
  
  if (mode === 'profile') {
    // 断面形状描画
    drawProfilePoints(ctx);
  } else {
    // 角度計測描画
    if (angles.outer.center && angles.inner.center && 
        angles.outer.points.length >= 2 && angles.inner.points.length >= 2) {
      drawRemainingArea(ctx);
    }

    // 角度補助描画（15点対応版：実際に曲線で各点を結ぶ）
    function drawMultiPointAngle(st, colorLine) {
      if (!st.center) return;
      
      // 中心点を描画
      ctx.fillStyle = colorLine;
      ctx.strokeStyle = colorLine;
      ctx.lineWidth = 3/scale;
      
      ctx.beginPath();
      ctx.arc(st.center.x, st.center.y, 5/scale, 0, Math.PI*2);
      ctx.fill();
      
      // 点が設定されている場合のみ描画
      if (st.points.length >= 2) {
        // 弧上の全ての点を描画
        for (let i = 0; i < st.points.length; i++) {
          const point = st.points[i];
          const isEndPoint = (i === 0 || i === st.points.length - 1);
          const radius = isEndPoint ? 4/scale : 3/scale;
          
          ctx.fillStyle = isEndPoint ? colorLine : 'rgba(255,255,255,0.8)';
          ctx.beginPath();
          ctx.arc(point.x, point.y, radius, 0, Math.PI*2);
          ctx.fill();
          
          if (isEndPoint) {
            ctx.strokeStyle = colorLine;
            ctx.lineWidth = 2/scale;
            ctx.beginPath();
            ctx.arc(point.x, point.y, radius, 0, Math.PI*2);
            ctx.stroke();
          }
          
          // 中心からの線
          ctx.strokeStyle = colorLine;
          ctx.lineWidth = isEndPoint ? 2/scale : 1/scale;
          ctx.beginPath();
          ctx.moveTo(st.center.x, st.center.y);
          ctx.lineTo(point.x, point.y);
          ctx.stroke();
        }
        
        // ★★ 15点対応：実際に曲線で各点を結ぶ ★★
        ctx.strokeStyle = colorLine;
        ctx.lineWidth = 3/scale;
        ctx.beginPath();
        
        // 最初の点から開始
        ctx.moveTo(st.points[0].x, st.points[0].y);
        
        if (st.points.length === 2) {
          // 2点の場合：二次ベジェ曲線で弧状に接続
          const p1 = st.points[0];
          const p2 = st.points[1];
          const center = st.center;
          
          // 中心角を計算
          let ang1 = Math.atan2(p1.y - center.y, p1.x - center.x);
          let ang2 = Math.atan2(p2.y - center.y, p2.x - center.x);
          
          if (ang1 < 0) ang1 += 2 * Math.PI;
          if (ang2 < 0) ang2 += 2 * Math.PI;
          
          // 中間角度を計算
          let midAngle;
          let diff = ang2 - ang1;
          if (Math.abs(diff) > Math.PI) {
            // 大弧の場合
            if (diff > 0) {
              midAngle = ang1 + (diff - 2 * Math.PI) / 2;
            } else {
              midAngle = ang1 + (diff + 2 * Math.PI) / 2;
            }
          } else {
            // 小弧の場合
            midAngle = ang1 + diff / 2;
          }
          
          // 制御点を中心からの平均距離で配置
          const avgRadius = (Math.hypot(p1.x - center.x, p1.y - center.y) + 
                            Math.hypot(p2.x - center.x, p2.y - center.y)) / 2;
          
          const cpx = center.x + Math.cos(midAngle) * avgRadius;
          const cpy = center.y + Math.sin(midAngle) * avgRadius;
          
          ctx.quadraticCurveTo(cpx, cpy, p2.x, p2.y);
          
        } else {
          // 3点以上の場合：各点間を滑らかな曲線で接続
          for (let i = 1; i < st.points.length; i++) {
            const current = st.points[i];
            const prev = st.points[i - 1];
            const center = st.center;
            
            // 前の点と現在の点の中間角度を計算
            let prevAngle = Math.atan2(prev.y - center.y, prev.x - center.x);
            let currAngle = Math.atan2(current.y - center.y, current.x - center.x);
            
            if (prevAngle < 0) prevAngle += 2 * Math.PI;
            if (currAngle < 0) currAngle += 2 * Math.PI;
            
            let midAngle = (prevAngle + currAngle) / 2;
            
            // 角度差が大きい場合の調整
            let diff = currAngle - prevAngle;
            if (Math.abs(diff) > Math.PI) {
              if (diff > 0) {
                midAngle = (prevAngle + currAngle - 2 * Math.PI) / 2;
              } else {
                midAngle = (prevAngle + currAngle + 2 * Math.PI) / 2;
              }
            }
            
            // 制御点の距離を計算
            const prevRadius = Math.hypot(prev.x - center.x, prev.y - center.y);
            const currRadius = Math.hypot(current.x - center.x, current.y - center.y);
            const avgRadius = (prevRadius + currRadius) / 2;
            
            // 制御点を配置
            const cpx = center.x + Math.cos(midAngle) * avgRadius;
            const cpy = center.y + Math.sin(midAngle) * avgRadius;
            
            ctx.quadraticCurveTo(cpx, cpy, current.x, current.y);
          }
        }
        
        ctx.stroke();
        
      } else if (st.points.length === 1) {
        // 1点のみの場合
        const point = st.points[0];
        
        ctx.fillStyle = colorLine;
        ctx.beginPath();
        ctx.arc(point.x, point.y, 4/scale, 0, Math.PI*2);
        ctx.fill();
        
        ctx.strokeStyle = colorLine;
        ctx.lineWidth = 2/scale;
        ctx.beginPath();
        ctx.moveTo(st.center.x, st.center.y);
        ctx.lineTo(point.x, point.y);
        ctx.stroke();
      }
    }
    
    // 外径・内径それぞれに対して弧描画（点がある場合のみ）
    drawMultiPointAngle(angles.outer, '#1abc9c');
    drawMultiPointAngle(angles.inner, '#9b59b6');
  }
  
  ctx.restore();
}

// イベント処理（長押し防止＋ピンチズーム対応）
function wireCanvasEvents() {
  const canvas = document.getElementById('surface-canvas');
  let panning = false;
  let last = {x:0, y:0};
  
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  
  canvas.addEventListener('mousedown', e => {
    mouseDownTime = Date.now();
    tapPossible = true;
    
    if (e.button === 2) {
      panning = true;
      last = {x:e.clientX, y:e.clientY};
      return;
    }
    
    const crossMode = getCrossMode();
    const mode = currentMode();
    
    if (crossMode === 'swipe' && mode !== 'profile') {
      swipeStartPos = {x: e.clientX, y: e.clientY};
      initialCrossPos = { x: dynamicCrossCenter.x, y: dynamicCrossCenter.y };
      swipeMode = true;
      tapPossible = false;
    }
  });
  
  canvas.addEventListener('mousemove', e => {
    if (panning && e.buttons === 2) {
      offset.x += e.clientX - last.x;
      offset.y += e.clientY - last.y;
      last = {x:e.clientX, y:e.clientY};
      redraw();
    } else if (swipeMode && e.buttons === 1) {
      tapPossible = false;
      const deltaX = e.clientX - swipeStartPos.x;
      const deltaY = e.clientY - swipeStartPos.y;
      
      const scaleX = canvas.width / canvas.getBoundingClientRect().width;
      const scaleY = canvas.height / canvas.getBoundingClientRect().height;
      
      dynamicCrossCenter.x = initialCrossPos.x + (deltaX * scaleX / scale);
      dynamicCrossCenter.y = initialCrossPos.y + (deltaY * scaleY / scale);
      
      dynamicCrossCenter.x = Math.max(0, Math.min(canvas.width, dynamicCrossCenter.x));
      dynamicCrossCenter.y = Math.max(0, Math.min(canvas.height, dynamicCrossCenter.y));
      
      redraw();
    }
  });
  
  canvas.addEventListener('mouseup', e => {
    if (panning) {
      panning = false;
      return;
    }
    
    const elapsed = Date.now() - mouseDownTime;
    
    if (swipeMode) {
      swipeMode = false;
      const deltaX = e.clientX - swipeStartPos.x;
      const deltaY = e.clientY - swipeStartPos.y;
      const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
      
      if (distance < 10 && elapsed < 300) { // 短いタップ
        const pos = getCanvasPos(canvas, e.clientX, e.clientY);
        handleTap(pos);
      }
      return;
    }
    
    if (tapPossible && elapsed < 300) { // タップとして認定
      const pos = getCanvasPos(canvas, e.clientX, e.clientY);
      handleTap(pos);
    }
    
    tapPossible = true;
  });

  // タッチ操作（ピンチズーム対応）
  canvas.addEventListener('touchstart', e => {
    tapStartTime = Date.now();
    tapPossible = true;
    
    if (e.touches.length === 2) {
      // ピンチズーム開始
      pinchMode = true;
      pinchStartDistance = getDistance(e.touches[0], e.touches[1]);
      pinchStartScale = scale;
      lastTouchDistance = pinchStartDistance;
      tapPossible = false;
    } else if (e.touches.length === 1) {
      const t = e.touches[0];
      const crossMode = getCrossMode();
      
      if (crossMode === 'swipe' && currentMode() !== 'profile') {
        swipeStartPos = {x: t.clientX, y: t.clientY};
        initialCrossPos = { x: dynamicCrossCenter.x, y: dynamicCrossCenter.y };
        swipeMode = true;
        tapPossible = false;
      }
    }
    e.preventDefault();
  }, {passive: false});

  canvas.addEventListener('touchmove', e => {
    if (e.touches.length === 2 && pinchMode) {
      // ピンチズーム処理
      tapPossible = false;
      const currentDistance = getDistance(e.touches[0], e.touches[1]);
      const scaleChange = currentDistance / pinchStartDistance;
      
      // スケールの制限（0.1倍から5倍まで）
      const newScale = Math.max(0.1, Math.min(5.0, pinchStartScale * scaleChange));
      
      if (newScale !== scale) {
        // ピンチの中心点を計算
        const rect = canvas.getBoundingClientRect();
        const centerX = ((e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left) * (canvas.width / rect.width);
        const centerY = ((e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top) * (canvas.height / rect.height);
        
        // ズーム中心を基準にオフセットを調整
        const scaleDiff = newScale - scale;
        offset.x -= (centerX - offset.x) * scaleDiff / scale;
        offset.y -= (centerY - offset.y) * scaleDiff / scale;
        
        scale = newScale;
        redraw();
      }
      
      lastTouchDistance = currentDistance;
    } else if (e.touches.length === 1 && swipeMode) {
      tapPossible = false;
      const t = e.touches[0];
      const deltaX = t.clientX - swipeStartPos.x;
      const deltaY = t.clientY - swipeStartPos.y;
      
      const scaleX = canvas.width / canvas.getBoundingClientRect().width;
      const scaleY = canvas.height / canvas.getBoundingClientRect().height;
      
      dynamicCrossCenter.x = initialCrossPos.x + (deltaX * scaleX / scale);
      dynamicCrossCenter.y = initialCrossPos.y + (deltaY * scaleY / scale);
      
      dynamicCrossCenter.x = Math.max(0, Math.min(canvas.width, dynamicCrossCenter.x));
      dynamicCrossCenter.y = Math.max(0, Math.min(canvas.height, dynamicCrossCenter.y));
      
      redraw();
    }
    e.preventDefault();
  }, {passive: false});

  canvas.addEventListener('touchend', e => {
    const elapsed = Date.now() - tapStartTime;
    
    if (pinchMode) {
      pinchMode = false;
      pinchStartDistance = 0;
      pinchStartScale = 1;
      return;
    }
    
    if (swipeMode) {
      swipeMode = false;
      if (e.changedTouches.length > 0) {
        const t = e.changedTouches[0];
        const deltaX = t.clientX - swipeStartPos.x;
        const deltaY = t.clientY - swipeStartPos.y;
        const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
        
        if (distance < 15 && elapsed < 300) {
          const pos = getCanvasPos(canvas, t.clientX, t.clientY);
          handleTap(pos);
        }
      }
      return;
    }
    
    if (tapPossible && elapsed < 300) { // タップとして認定
      const t = e.changedTouches[0];
      const pos = getCanvasPos(canvas, t.clientX, t.clientY);
      handleTap(pos);
    }
    
    tapPossible = true;
  });

  // マウスホイールズーム
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mouseX = (e.clientX - rect.left) * (canvas.width / rect.width);
    const mouseY = (e.clientY - rect.top) * (canvas.height / rect.height);
    
    const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
    const newScale = Math.max(0.1, Math.min(5.0, scale * zoomFactor));
    
    if (newScale !== scale) {
      const scaleDiff = newScale - scale;
      offset.x -= (mouseX - offset.x) * scaleDiff / scale;
      offset.y -= (mouseY - offset.y) * scaleDiff / scale;
      scale = newScale;
      redraw();
    }
  });
}

function wireToggles() {
  ['show-grid', 'show-crosshair'].forEach(id => {
    const elem = document.getElementById(id);
    if (elem) elem.addEventListener('change', redraw);
  });

  ['minor-outer', 'minor-inner'].forEach(id => {
    const elem = document.getElementById(id);
    if (!elem) return;
    
    elem.addEventListener('change', () => {
      const type = id.includes('outer') ? 'outer' : 'inner';
      const st = angles[type];
      if (st.center && st.points.length >= 2) {
        const isMinor = elem.checked;
        const theta = calculateMultiPointAngle(st.center, st.points, isMinor);
        st.minor = isMinor;
        st.theta = theta;
        document.getElementById(`theta-${type}`).textContent = theta.toFixed(1);
        document.getElementById(`theta_${type}_input`).value = theta.toFixed(3);
        redraw();
      }
    });
  });

  // モード切替の監視
  document.querySelectorAll('input[name="angle-mode"]').forEach(radio => {
    radio.addEventListener('change', switchMode);
  });
}

// フォーム処理
function handleForm() {
  const form = document.getElementById('analysisForm');
  if (!form) return;
  
  form.addEventListener('submit', e => {
    e.preventDefault();
    
    // 手動入力の検証
    const requiredFields = ['surface_diameter', 'center_diameter', 'back_diameter', 'inner_diameter', 'height'];
    const missingFields = requiredFields.filter(fieldId => {
      const element = document.getElementById(fieldId);
      return !element || !element.value || parseFloat(element.value) <= 0;
    });
    
    if (missingFields.length > 0) {
      alert(`以下の寸法を入力してください: ${missingFields.map(f => f.replace(/_/g, ' ')).join(', ')}`);
      return;
    }
    
    const tOut = parseFloat(document.getElementById('theta_outer_input').value || 'NaN');
    const tIn = parseFloat(document.getElementById('theta_inner_input').value || 'NaN');
    
    if (!(isFinite(tOut) && isFinite(tIn))) {
      alert('外径・内径の角度を取得してください。');
      return;
    }

    const fd = new FormData(form);
    fd.append('timestamp', Date.now().toString());
    
    fetch('/analyze', {
      method: 'POST',
      body: fd,
      cache: 'no-cache'
    })
    .then(r => r.json())
    .then(data => {
      if (data.error) {
        alert('エラー: ' + data.error);
        return;
      }
      
      document.getElementById('area-result').textContent = data.remain_area_ratio;
      document.getElementById('volume-result').textContent = data.remain_volume_ratio;
      document.getElementById('surface-result').textContent = data.remain_surface_ratio;
      document.getElementById('d-theta-outer').textContent = data.theta_outer_deg;
      document.getElementById('d-theta-inner').textContent = data.theta_inner_deg;
      document.getElementById('m-surface').textContent = data.surface_diameter_cm;
      document.getElementById('m-back').textContent = data.back_diameter_cm;
      document.getElementById('m-inner').textContent = data.inner_diameter_cm;
      document.getElementById('m-height').textContent = data.height_cm;
      document.getElementById('ideal-volume').textContent = data.ideal_volume_cm3;
      document.getElementById('remain-volume').textContent = data.remaining_volume_cm3;
      
      // 器壁詳細結果の表示
      if (data.wall_max_cm && data.wall_min_cm && data.wall_center_cm) {
        document.getElementById('d-wall-max').textContent = data.wall_max_cm;
        document.getElementById('d-wall-min').textContent = data.wall_min_cm;
        document.getElementById('d-wall-center').textContent = data.wall_center_cm;
        document.getElementById('wall-detail-result').style.display = 'block';
      }
      
      document.getElementById('result').style.display = 'block';
    })
    .catch(err => {
      console.error(err);
      alert('通信エラー');
    });
  });
}

// 初期化
document.addEventListener('DOMContentLoaded', () => {
  setupSurface();
  wireCanvasEvents();
  wireToggles();
  handleForm();
  switchMode(); // 初期表示設定
  
  updateArcPointsDisplay('outer');
  updateArcPointsDisplay('inner');
});