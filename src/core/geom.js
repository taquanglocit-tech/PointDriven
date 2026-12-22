// geom.js - Thư viện toán hình học 3D cho Cuboid & LiDAR
// Hỗ trợ Euler XYZ, giữ đáy, bám mặt đất và biến đổi hệ toạ độ tương đối (Ghost Frames)
// Tác giả: taquanglocit-tech

(() => {
  const SP = (globalThis.CVATSuperPro ||= {});

  function pointsToBox(points) {
    return {
      c: [points[0], points[1], points[2]],
      r: [points[3], points[4], points[5]],
      s: [points[6], points[7], points[8]],
    };
  }

  function boxToPoints(box, basePoints) {
    const out = basePoints ? basePoints.slice() : new Array(16).fill(0);
    while (out.length < 16) out.push(0);
    out[0] = box.c[0]; out[1] = box.c[1]; out[2] = box.c[2];
    out[3] = box.r[0]; out[4] = box.r[1]; out[5] = box.r[2];
    out[6] = box.s[0]; out[7] = box.s[1]; out[8] = box.s[2];
    return out;
  }

  function cloneBox(box) {
    return { c: box.c.slice(), r: box.r.slice(), s: box.s.slice() };
  }

  // 3 trục cục bộ (Local axes) trong toạ độ thế giới (Euler XYZ của Three.js)
  function axes(r) {
    const a = Math.cos(r[0]), b = Math.sin(r[0]);
    const c = Math.cos(r[1]), d = Math.sin(r[1]);
    const e = Math.cos(r[2]), f = Math.sin(r[2]);
    const ae = a * e, af = a * f, be = b * e, bf = b * f;
    return {
      ex: [c * e, af + be * d, bf - ae * d],
      ey: [-c * f, ae - bf * d, be + af * d],
      ez: [d, -b * c, a * c],
    };
  }

  function axesToEuler(ax) {
    const m11 = ax.ex[0], m12 = ax.ey[0], m13 = ax.ez[0];
    const m22 = ax.ey[1], m23 = ax.ez[1];
    const m32 = ax.ey[2], m33 = ax.ez[2];
    const y = Math.asin(Math.min(1, Math.max(-1, m13)));
    if (Math.abs(m13) < 0.9999999) {
      return [Math.atan2(-m23, m33), y, Math.atan2(-m12, m11)];
    }
    return [Math.atan2(m32, m22), y, 0];
  }

  function rotateLocal(r, axis, angle) {
    const ax = axes(r);
    const keys = ['ex', 'ey', 'ez'];
    const j = keys[(axis + 1) % 3], k = keys[(axis + 2) % 3];
    const c = Math.cos(angle), s = Math.sin(angle);
    const ej = ax[j], ek = ax[k];
    const out = { ...ax };
    out[j] = [0, 1, 2].map((i) => c * ej[i] + s * ek[i]);
    out[k] = [0, 1, 2].map((i) => -s * ej[i] + c * ek[i]);
    return axesToEuler(out);
  }

  // Đảo chiều hướng đầu xe 180 độ quanh trục thẳng đứng ez
  function quickFlipHeading(r) {
    return rotateLocal(r, 2, Math.PI);
  }

  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const add = (u, v) => [u[0] + v[0], u[1] + v[1], u[2] + v[2]];
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const scale = (u, k) => [u[0] * k, u[1] * k, u[2] * k];
  const cross = (u, v) => [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const norm = (u) => Math.hypot(u[0], u[1], u[2]);
  const normalize = (u) => {
    const l = norm(u);
    return l > 1e-9 ? scale(u, 1 / l) : [0, 0, 1];
  };

  function worldToLocal(p, c, ax) {
    const v = sub(p, c);
    return [dot(v, ax.ex), dot(v, ax.ey), dot(v, ax.ez)];
  }

  function localToWorld(q, c, ax) {
    return add(c, add(scale(ax.ex, q[0]), add(scale(ax.ey, q[1]), scale(ax.ez, q[2]))));
  }

  function boxCorners(box) {
    const ax = axes(box.r);
    const [hx, hy, hz] = box.s.map((v) => v / 2);
    const out = [];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          out.push(localToWorld([sx * hx, sy * hy, sz * hz], box.c, ax));
        }
      }
    }
    return out;
  }

  const BOX_EDGES = [
    [0, 1], [2, 3], [4, 5], [6, 7], // dọc z
    [0, 2], [1, 3], [4, 6], [5, 7], // dọc y
    [0, 4], [1, 5], [2, 6], [3, 7], // dọc x
  ];

  // Đổi kích thước giữ đáy box (-z) cố định
  function resizeKeepBottom(box, newSize) {
    const out = cloneBox(box);
    const ax = axes(box.r);
    const dh = (newSize[2] - box.s[2]) / 2;
    out.c = add(box.c, scale(ax.ez, dh));
    out.s = newSize.slice();
    return out;
  }

  function poseFromBox(box) {
    return { c: box.c.slice(), r: box.r.slice() };
  }

  function invertRigidPose(pose) {
    const ax = axes(pose.r);
    const ex = ax.ex, ey = ax.ey, ez = ax.ez;
    const invEx = [ex[0], ey[0], ez[0]];
    const invEy = [ex[1], ey[1], ez[1]];
    const invEz = [ex[2], ey[2], ez[2]];
    const c = [
      -(invEx[0] * pose.c[0] + invEx[1] * pose.c[1] + invEx[2] * pose.c[2]),
      -(invEy[0] * pose.c[0] + invEy[1] * pose.c[1] + invEy[2] * pose.c[2]),
      -(invEz[0] * pose.c[0] + invEz[1] * pose.c[1] + invEz[2] * pose.c[2]),
    ];
    return { c, r: axesToEuler({ ex: invEx, ey: invEy, ez: invEz }) };
  }

  function composeRigidPose(poseA, poseB) {
    const axA = axes(poseA.r);
    const axB = axes(poseB.r);
    const ex = localToWorld(axA.ex, [0, 0, 0], axB);
    const ey = localToWorld(axA.ey, [0, 0, 0], axB);
    const ez = localToWorld(axA.ez, [0, 0, 0], axB);
    const c = add(poseB.c, localToWorld(poseA.c, [0, 0, 0], axB));
    return { c, r: axesToEuler({ ex, ey, ez }) };
  }

  function percentile(sorted, p) {
    if (!sorted.length) return NaN;
    const i = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
    return sorted[i];
  }

  // Ước lượng cao độ mặt đất từ đám mây điểm quanh box
  function estimateGround(xyz, box, opts = {}) {
    const margin = opts.margin ?? 1.0;
    const below = opts.below ?? 1.0;
    const above = opts.above ?? 0.6;
    const minPoints = opts.minPoints ?? 15;
    const ax = axes(box.r);
    const ix = box.s[0] / 2, iy = box.s[1] / 2;
    const hx = ix + margin, hy = iy + margin;
    const bottom = -box.s[2] / 2;
    const ring = [], inner = [];
    const c = box.c;

    for (let i = 0; i < xyz.length; i += 3) {
      const vx = xyz[i] - c[0], vy = xyz[i + 1] - c[1], vz = xyz[i + 2] - c[2];
      const qx = vx * ax.ex[0] + vy * ax.ex[1] + vz * ax.ex[2];
      if (qx < -hx || qx > hx) continue;
      const qy = vx * ax.ey[0] + vy * ax.ey[1] + vz * ax.ey[2];
      if (qy < -hy || qy > hy) continue;
      const qz = vx * ax.ez[0] + vy * ax.ez[1] + vz * ax.ez[2];
      if (qz < bottom - below || qz > bottom + above) continue;
      if (Math.abs(qx) > ix || Math.abs(qy) > iy) ring.push(qz);
      else inner.push(qz);
    }

    if (ring.length >= minPoints) {
      const bin = 0.02;
      const lo = bottom - below;
      const bins = new Float64Array(Math.ceil((below + above) / bin) + 1);
      for (const z of ring) bins[Math.min(bins.length - 1, Math.floor((z - lo) / bin))] += 1;
      let best = 0, bestScore = -1;
      for (let i = 0; i < bins.length; i++) {
        const score = bins[i] + 0.5 * ((bins[i - 1] || 0) + (bins[i + 1] || 0));
        if (score > bestScore) { bestScore = score; best = i; }
      }
      const peak = lo + (best + 0.5) * bin;
      const near = ring.filter((z) => Math.abs(z - peak) <= 0.05).sort((p, q) => p - q);
      if (near.length >= minPoints) return { localZ: percentile(near, 0.5), count: near.length };
    }

    const all = ring.concat(inner).sort((p, q) => p - q);
    if (all.length < minPoints) return null;
    return { localZ: percentile(all, 0.05), count: all.length };
  }

  // Tự động hút đáy box chạm mặt đất (cơ bản)
  function snapToGround(xyz, box, opts) {
    return snapToGroundTerrain(xyz, box, opts);
  }

  // Ước lượng mặt phẳng mặt đất địa hình (cao độ z0 + độ dốc Pitch & Roll)
  function estimateGroundTerrain(xyz, box, opts = {}) {
    if (!xyz || !xyz.length || !box) return null;
    const margin = opts.margin ?? 0.8;
    const below = opts.below ?? 0.8;
    const above = opts.above ?? 0.4;
    const minPoints = opts.minPoints ?? 12;
    const maxPitchDeg = opts.maxPitchDeg ?? 5.0; // Giới hạn dốc tối đa ±5 độ
    const maxRollDeg = opts.maxRollDeg ?? 3.0;   // Giới hạn nghiêng ngang tối đa ±3 độ
    const ax = axes(box.r);
    const ix = box.s[0] / 2, iy = box.s[1] / 2;
    const hx = ix + margin, hy = iy + margin;
    const bottom = -box.s[2] / 2;
    const c = box.c;

    // Thu thập các điểm LiDAR quanh vành đai tiếp xúc mặt đất của xe
    const groundPts = [];
    for (let i = 0; i < xyz.length; i += 3) {
      const vx = xyz[i] - c[0], vy = xyz[i + 1] - c[1], vz = xyz[i + 2] - c[2];
      const qx = vx * ax.ex[0] + vy * ax.ex[1] + vz * ax.ex[2];
      if (qx < -hx || qx > hx) continue;
      const qy = vx * ax.ey[0] + vy * ax.ey[1] + vz * ax.ey[2];
      if (qy < -hy || qy > hy) continue;
      const qz = vx * ax.ez[0] + vy * ax.ez[1] + vz * ax.ez[2];
      if (qz < bottom - below || qz > bottom + above) continue;

      // Điểm thuộc vành đai ngoài hoặc dưới gầm xe nhưng sát sàn
      const isRing = Math.abs(qx) > ix || Math.abs(qy) > iy;
      const isUnderBottom = qz <= bottom + 0.08;
      if (isRing || isUnderBottom) {
        groundPts.push({ x: qx, y: qy, z: qz });
      }
    }

    if (groundPts.length < minPoints) {
      return null;
    }

    // Phân vị z để tìm cao độ nền trung vị (median)
    const zVals = groundPts.map((p) => p.z).sort((a, b) => a - b);
    const medianZ = percentile(zVals, 0.5);

    // Lọc bỏ outlier theo z (loại bỏ các điểm cách xa median > 15cm)
    const validPts = groundPts.filter((p) => Math.abs(p.z - medianZ) <= 0.15);
    if (validPts.length < minPoints) {
      return { localZ: medianZ, pitchRad: 0, rollRad: 0, count: groundPts.length, hasSlope: false };
    }

    // Fit mặt phẳng bằng Least Squares: z = p * x + q * y + z0
    let sumX = 0, sumY = 0, sumZ = 0;
    const N = validPts.length;

    for (const pt of validPts) {
      sumX += pt.x; sumY += pt.y; sumZ += pt.z;
    }

    const meanX = sumX / N, meanY = sumY / N, meanZ = sumZ / N;
    let sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
    for (const pt of validPts) {
      const dx = pt.x - meanX;
      const dy = pt.y - meanY;
      const dz = pt.z - meanZ;
      sxx += dx * dx;
      syy += dy * dy;
      sxy += dx * dy;
      sxz += dx * dz;
      syz += dy * dz;
    }

    const det = sxx * syy - sxy * sxy;
    let p = 0, q = 0;
    if (Math.abs(det) > 1e-4) {
      p = (syy * sxz - sxy * syz) / det;
      q = (sxx * syz - sxy * sxz) / det;
    }

    // Giới hạn góc nghiêng an toàn
    const maxPitchRad = (maxPitchDeg * Math.PI) / 180;
    const maxRollRad = (maxRollDeg * Math.PI) / 180;

    let pitchRad = Math.atan(p);
    let rollRad = Math.atan(q);

    pitchRad = Math.max(-maxPitchRad, Math.min(maxPitchRad, pitchRad));
    rollRad = Math.max(-maxRollRad, Math.min(maxRollRad, rollRad));

    const z0 = meanZ - p * meanX - q * meanY;

    return {
      localZ: z0,
      pitchRad,
      rollRad,
      count: validPts.length,
      hasSlope: Math.abs(pitchRad) > 0.003 || Math.abs(rollRad) > 0.003,
    };
  }

  // Tự động hút đáy box chạm mặt đất có xem xét độ dốc địa hình
  function snapToGroundTerrain(xyz, box, opts = {}) {
    const g = estimateGroundTerrain(xyz, box, opts);
    if (!g) return null;
    const ax = axes(box.r);
    const shift = g.localZ + box.s[2] / 2;
    let out = cloneBox(box);
    out.c = add(box.c, scale(ax.ez, shift));

    // Nếu cho phép tự xoay theo độ dốc địa hình
    if (opts.allowSlope !== false && g.hasSlope) {
      if (Math.abs(g.pitchRad) > 0.003) {
        out.r = rotateLocal(out.r, 1, -g.pitchRad);
      }
      if (Math.abs(g.rollRad) > 0.003) {
        out.r = rotateLocal(out.r, 0, g.rollRad);
      }
    }

    return {
      box: out,
      shift,
      pitchRad: g.pitchRad,
      rollRad: g.rollRad,
      count: g.count,
      hasSlope: g.hasSlope,
    };
  }

  // Ước tính mặt phẳng nghiêng không gian từ các xe mốc (Spatial Ground Plane Fitting)
  function fitSpatialTerrainPlane(anchors, opts = {}) {
    if (!anchors || !anchors.length) return null;

    const anchorData = [];
    for (const a of anchors) {
      if (!a || !a.box) continue;
      const ax = axes(a.box.r);
      let bottomZ = -a.box.s[2] / 2;
      let normWorld = ax.ez.slice();

      if (a.groundInfo && typeof a.groundInfo.localZ === 'number') {
        bottomZ = a.groundInfo.localZ;
        const pRad = a.groundInfo.pitchRad || 0;
        const rRad = a.groundInfo.rollRad || 0;
        if (Math.abs(pRad) > 1e-4 || Math.abs(rRad) > 1e-4) {
          const cp = Math.cos(pRad), sp = Math.sin(pRad);
          const cr = Math.cos(rRad), sr = Math.sin(rRad);
          // z = p*x + q*y + z0 => pháp tuyến hướng lên theo cục bộ là (-tan(pitch), -tan(roll), 1)
          const nLoc = [-sp * cr, -sr * cp, cp * cr];
          normWorld = normalize(add(scale(ax.ex, nLoc[0]), add(scale(ax.ey, nLoc[1]), scale(ax.ez, nLoc[2]))));
        }
      }

      // Điểm tiếp xúc đất tại tâm đáy xe trong toạ độ thế giới
      const groundPoint = add(a.box.c, scale(ax.ez, bottomZ));
      anchorData.push({
        box: a.box,
        point: groundPoint,
        normal: normWorld,
      });
    }

    if (anchorData.length < 1) return null;

    let planeNormal = [0, 0, 1];
    let planeD = 0;

    if (anchorData.length === 1) {
      // Trường hợp 1 mốc duy nhất: Sử dụng mặt phẳng tiếp diện tại điểm tiếp xúc đất của mốc đó
      planeNormal = anchorData[0].normal;
      if (planeNormal[2] < 0) planeNormal = scale(planeNormal, -1);
      if (planeNormal[2] < 0.85) {
        planeNormal = normalize([planeNormal[0] * 0.5, planeNormal[1] * 0.5, 0.9]);
      }
      planeD = -dot(planeNormal, anchorData[0].point);
    } else if (anchorData.length === 2) {
      // Trường hợp 2 mốc A và B:
      const pA = anchorData[0].point;
      const pB = anchorData[1].point;
      const vAB = sub(pB, pA);
      const lenAB = norm(vAB);
      if (lenAB < 1e-4) return null;

      const tAB = scale(vAB, 1 / lenAB); // Vector chỉ phương dọc từ A sang B
      const nAvg = normalize(add(anchorData[0].normal, anchorData[1].normal));

      // Pháp tuyến mặt phẳng phải vuông góc với tAB (vì mặt phẳng chứa cả A và B)
      let nPlane = sub(nAvg, scale(tAB, dot(nAvg, tAB)));
      if (norm(nPlane) < 1e-4) {
        const fallback = Math.abs(tAB[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
        nPlane = cross(tAB, fallback);
      }
      nPlane = normalize(nPlane);
      if (nPlane[2] < 0) nPlane = scale(nPlane, -1);
      if (nPlane[2] < 0.85) {
        nPlane = normalize([nPlane[0] * 0.5, nPlane[1] * 0.5, 0.9]);
      }
      planeNormal = nPlane;
      planeD = -dot(planeNormal, pA);
    } else {
      // Trường hợp >= 3 mốc: Fit mặt phẳng Least Squares z = p*x + q*y + z0
      const pts = anchorData.map((d) => d.point);
      let sumX = 0, sumY = 0, sumZ = 0;
      const N = pts.length;
      for (const p of pts) { sumX += p[0]; sumY += p[1]; sumZ += p[2]; }
      const meanX = sumX / N, meanY = sumY / N, meanZ = sumZ / N;
      let sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
      for (const p of pts) {
        const dx = p[0] - meanX, dy = p[1] - meanY, dz = p[2] - meanZ;
        sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
        sxz += dx * dz; syz += dy * dz;
      }
      const det = sxx * syy - sxy * sxy;
      let pSlope = 0, qSlope = 0;
      if (Math.abs(det) > 1e-4) {
        pSlope = (syy * sxz - sxy * syz) / det;
        qSlope = (sxx * syz - sxy * sxz) / det;
      }
      let nPlane = normalize([-pSlope, -qSlope, 1]);
      if (nPlane[2] < 0.85) {
        nPlane = normalize([nPlane[0] * 0.5, nPlane[1] * 0.5, 0.9]);
      }
      planeNormal = nPlane;
      planeD = -dot(planeNormal, [meanX, meanY, meanZ]);
    }

    const A = planeNormal[0], B = planeNormal[1], C = planeNormal[2];
    const D = planeD;

    return {
      normal: planeNormal,
      d: D,
      anchors: anchorData,
      getGroundZ: (x, y) => {
        if (Math.abs(C) < 1e-6) return 0;
        return -(A * x + B * y + D) / C;
      },
    };
  }

  // Áp dụng mặt phẳng không gian dốc lên 1 box (điều chỉnh cao độ Z và xoay Pitch/Roll theo góc Yaw của xe)
  function applySpatialPlaneToBox(box, plane, opts = {}) {
    if (!box || !plane) return null;
    if (!box.c?.every(Number.isFinite) || !box.r?.every(Number.isFinite) || !box.s?.every((v) => Number.isFinite(v) && v > 0)) {
      return null;
    }
    const ax = axes(box.r);
    if (!Number.isFinite(ax.ez[2]) || ax.ez[2] <= 0.1) return null; // Tránh xử lý box đang bị lật úp
    const targetZ = plane.getGroundZ(box.c[0], box.c[1]);
    if (!Number.isFinite(targetZ)) return null;
    const maxPitchDeg = opts.maxPitchDeg ?? 5.5;
    const maxRollDeg = opts.maxRollDeg ?? 3.5;

    // Chiếu pháp tuyến mặt phẳng vào hệ trục cục bộ của xe để tính góc dốc dọc mũi xe (Pitch) và nghiêng sườn (Roll)
    const n = plane.normal;
    const projForward = dot(n, ax.ex);
    const projSide = dot(n, ax.ey);

    const maxPitchRad = (maxPitchDeg * Math.PI) / 180;
    const maxRollRad = (maxRollDeg * Math.PI) / 180;

    let pitchRad = -Math.asin(Math.max(-0.25, Math.min(0.25, projForward)));
    let rollRad = Math.asin(Math.max(-0.25, Math.min(0.25, projSide)));

    pitchRad = Math.max(-maxPitchRad, Math.min(maxPitchRad, pitchRad));
    rollRad = Math.max(-maxRollRad, Math.min(maxRollRad, rollRad));

    let out = cloneBox(box);
    const halfH = box.s[2] / 2;
    out.c[2] = targetZ + halfH;

    if (opts.allowSlope !== false) {
      if (Math.abs(pitchRad) > 0.002) {
        out.r = rotateLocal(out.r, 1, pitchRad);
      }
      if (Math.abs(rollRad) > 0.002) {
        out.r = rotateLocal(out.r, 0, rollRad);
      }
    }

    return {
      box: out,
      groundZ: targetZ,
      pitchRad,
      rollRad,
      deltaZ: out.c[2] - box.c[2],
    };
  }

  // Căn đất mặt phẳng không gian cho danh sách đối tượng (chọn theo mốc Anchor)
  function snapObjectsToSpatialGround(boxes, anchorIndices = [0, boxes.length - 1], opts = {}) {
    if (!boxes || boxes.length < 2) return null;
    const rawAnchors = Array.isArray(anchorIndices) && anchorIndices.length ? anchorIndices : [0, boxes.length - 1];
    const validAnchors = rawAnchors.filter((idx) => typeof idx === 'number' && idx >= 0 && idx < boxes.length);
    if (!validAnchors.length) return null;

    const anchors = validAnchors.map((idx) => ({ box: boxes[idx], groundInfo: opts.groundInfos?.[idx] }));
    const plane = fitSpatialTerrainPlane(anchors, opts);
    if (!plane) return null;

    const results = boxes.map((box, idx) => {
      if (validAnchors.includes(idx) && opts.keepAnchors) {
        return { box: cloneBox(box), isAnchor: true, deltaZ: 0 };
      }
      const applied = applySpatialPlaneToBox(box, plane, opts);
      return { ...applied, isAnchor: validAnchors.includes(idx) };
    });

    return {
      plane,
      results,
    };
  }

  // Đếm nhanh số lượng điểm LiDAR nằm bên trong Bounding Box (tối ưu lọc thô AABB + 0 cấp phát mảng, < 0.15ms/frame)
  function countPointsInsideBox(xyz, box, margin = 0.02) {
    if (!xyz || !xyz.length || !box) return 0;
    const ax = axes(box.r);
    const hx = box.s[0] / 2 + margin;
    const hy = box.s[1] / 2 + margin;
    const hz = box.s[2] / 2 + margin;
    const c0 = box.c[0], c1 = box.c[1], c2 = box.c[2];

    const ex0 = ax.ex[0], ex1 = ax.ex[1], ex2 = ax.ex[2];
    const ey0 = ax.ey[0], ey1 = ax.ey[1], ey2 = ax.ey[2];
    const ez0 = ax.ez[0], ez1 = ax.ez[1], ez2 = ax.ez[2];

    // Bán kính bao theo 3 trục thế giới (AABB Pre-check) để loại nhanh 98% điểm ở xa chỉ bằng 1 phép trừ
    const rx = Math.abs(ex0) * hx + Math.abs(ey0) * hy + Math.abs(ez0) * hz;
    const ry = Math.abs(ex1) * hx + Math.abs(ey1) * hy + Math.abs(ez1) * hz;
    const rz = Math.abs(ex2) * hx + Math.abs(ey2) * hy + Math.abs(ez2) * hz;

    let count = 0;
    for (let i = 0; i < xyz.length; i += 3) {
      const vx = xyz[i] - c0;
      if (vx < -rx || vx > rx) continue;
      const vy = xyz[i + 1] - c1;
      if (vy < -ry || vy > ry) continue;
      const vz = xyz[i + 2] - c2;
      if (vz < -rz || vz > rz) continue;

      const qx = vx * ex0 + vy * ex1 + vz * ex2;
      if (qx < -hx || qx > hx) continue;
      const qy = vx * ey0 + vy * ey1 + vz * ey2;
      if (qy < -hy || qy > hy) continue;
      const qz = vx * ez0 + vy * ez1 + vz * ez2;
      if (qz < -hz || qz > hz) continue;
      count += 1;
    }
    return count;
  }

  // Lọc các điểm LiDAR nằm bên trong một Bounding Box
  function getPointsInsideBox(xyz, box, margin = 0.05) {
    if (!xyz || !xyz.length) return new Float32Array(0);
    const ax = axes(box.r);
    const hx = box.s[0] / 2 + margin;
    const hy = box.s[1] / 2 + margin;
    const hz = box.s[2] / 2 + margin;
    const c0 = box.c[0], c1 = box.c[1], c2 = box.c[2];

    const ex0 = ax.ex[0], ex1 = ax.ex[1], ex2 = ax.ex[2];
    const ey0 = ax.ey[0], ey1 = ax.ey[1], ey2 = ax.ey[2];
    const ez0 = ax.ez[0], ez1 = ax.ez[1], ez2 = ax.ez[2];

    const rx = Math.abs(ex0) * hx + Math.abs(ey0) * hy + Math.abs(ez0) * hz;
    const ry = Math.abs(ex1) * hx + Math.abs(ey1) * hy + Math.abs(ez1) * hz;
    const rz = Math.abs(ex2) * hx + Math.abs(ey2) * hy + Math.abs(ez2) * hz;

    const inside = [];
    for (let i = 0; i < xyz.length; i += 3) {
      const vx = xyz[i] - c0;
      if (vx < -rx || vx > rx) continue;
      const vy = xyz[i + 1] - c1;
      if (vy < -ry || vy > ry) continue;
      const vz = xyz[i + 2] - c2;
      if (vz < -rz || vz > rz) continue;

      const qx = vx * ex0 + vy * ex1 + vz * ex2;
      if (qx < -hx || qx > hx) continue;
      const qy = vx * ey0 + vy * ey1 + vz * ey2;
      if (qy < -hy || qy > hy) continue;
      const qz = vx * ez0 + vy * ez1 + vz * ez2;
      if (qz < -hz || qz > hz) continue;
      inside.push(xyz[i], xyz[i + 1], xyz[i + 2]);
    }
    return new Float32Array(inside);
  }

  // Biến đổi các điểm laser từ srcBox sang hệ toạ độ của dstBox (Dành riêng cho Ghost Frames)
  function transformPointsBetweenBoxes(pointsXYZ, srcBox, dstBox) {
    const srcAx = axes(srcBox.r);
    const dstAx = axes(dstBox.r);
    const out = new Float32Array(pointsXYZ.length);
    for (let i = 0; i < pointsXYZ.length; i += 3) {
      const p = [pointsXYZ[i], pointsXYZ[i + 1], pointsXYZ[i + 2]];
      const local = worldToLocal(p, srcBox.c, srcAx);
      const world = localToWorld(local, dstBox.c, dstAx);
      out[i] = world[0];
      out[i + 1] = world[1];
      out[i + 2] = world[2];
    }
    return out;
  }

  // Đổi kích thước box giữ cố định một mép/mặt neo (Anchor Face)
  function resizeKeepAnchor(box, face, newDim) {
    const out = cloneBox(box);
    const ax = axes(box.r);
    if (face === 'top') {
      // Giữ cố định đáy (-z), chỉ thay đổi nóc (+z), newDim là chiều cao H mới
      const dh = (newDim - box.s[2]) / 2;
      out.c = add(box.c, scale(ax.ez, dh));
      out.s = [box.s[0], box.s[1], Number(newDim.toFixed(3))];
    } else if (face === 'front') {
      // Giữ cố định đuôi (-x), chỉ thay đổi mũi xe (+x), newDim là chiều dài L mới
      const dl = (newDim - box.s[0]) / 2;
      out.c = add(box.c, scale(ax.ex, dl));
      out.s = [Number(newDim.toFixed(3)), box.s[1], box.s[2]];
    } else if (face === 'back') {
      // Giữ cố định mũi xe (+x), chỉ thay đổi đuôi (-x), newDim là chiều dài L mới
      const dl = -(newDim - box.s[0]) / 2;
      out.c = add(box.c, scale(ax.ex, dl));
      out.s = [Number(newDim.toFixed(3)), box.s[1], box.s[2]];
    } else if (face === 'left') {
      // Giữ cố định sườn phải (-y), chỉ thay đổi sườn trái (+y), newDim là chiều rộng W mới
      const dw = (newDim - box.s[1]) / 2;
      out.c = add(box.c, scale(ax.ey, dw));
      out.s = [box.s[0], Number(newDim.toFixed(3)), box.s[2]];
    } else if (face === 'right') {
      // Giữ cố định sườn trái (+y), chỉ thay đổi sườn phải (-y), newDim là chiều rộng W mới
      const dw = -(newDim - box.s[1]) / 2;
      out.c = add(box.c, scale(ax.ey, dw));
      out.s = [box.s[0], Number(newDim.toFixed(3)), box.s[2]];
    } else if (face === 'width') {
      // Nở/co đều 2 bên sườn xe, tâm giữ nguyên, newDim là chiều rộng W mới
      out.s = [box.s[0], Number(newDim.toFixed(3)), box.s[2]];
    }
    return out;
  }

  // Lấy cực trị (min/max tọa độ cục bộ của xe) của các điểm nằm trong/gần box
  function getBoxLocalExtents(xyz, box, searchMargin = 0.15) {
    if (!xyz || !xyz.length || !box) return null;
    const ax = axes(box.r);
    const hx = box.s[0] / 2 + searchMargin;
    const hy = box.s[1] / 2 + searchMargin;
    const hz = box.s[2] / 2 + searchMargin;
    const c0 = box.c[0], c1 = box.c[1], c2 = box.c[2];

    const ex0 = ax.ex[0], ex1 = ax.ex[1], ex2 = ax.ex[2];
    const ey0 = ax.ey[0], ey1 = ax.ey[1], ey2 = ax.ey[2];
    const ez0 = ax.ez[0], ez1 = ax.ez[1], ez2 = ax.ez[2];

    const rx = Math.abs(ex0) * hx + Math.abs(ey0) * hy + Math.abs(ez0) * hz;
    const ry = Math.abs(ex1) * hx + Math.abs(ey1) * hy + Math.abs(ez1) * hz;
    const rz = Math.abs(ex2) * hx + Math.abs(ey2) * hy + Math.abs(ez2) * hz;

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    let count = 0;

    for (let i = 0; i < xyz.length; i += 3) {
      const vx = xyz[i] - c0;
      if (vx < -rx || vx > rx) continue;
      const vy = xyz[i + 1] - c1;
      if (vy < -ry || vy > ry) continue;
      const vz = xyz[i + 2] - c2;
      if (vz < -rz || vz > rz) continue;

      const qx = vx * ex0 + vy * ex1 + vz * ex2;
      if (qx < -hx || qx > hx) continue;
      const qy = vx * ey0 + vy * ey1 + vz * ey2;
      if (qy < -hy || qy > hy) continue;
      const qz = vx * ez0 + vy * ez1 + vz * ez2;
      if (qz < -hz || qz > hz) continue;

      if (qx < minX) minX = qx;
      if (qx > maxX) maxX = qx;
      if (qy < minY) minY = qy;
      if (qy > maxY) maxY = qy;
      if (qz < minZ) minZ = qz;
      if (qz > maxZ) maxZ = qz;
      count++;
    }

    if (count < 3) return null;
    return {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
      count,
    };
  }

  // Chuyển vị vật tĩnh dựa trên chuyển động của vật mốc tham chiếu (Static Reference Transfer)
  function transferStaticBox(refBoxAnchor, targetBoxAnchor, refBoxTarget) {
    const axRefAnchor = axes(refBoxAnchor.r);
    const axTgtAnchor = axes(targetBoxAnchor.r);
    const axRefTarget = axes(refBoxTarget.r);

    // 1. Tọa độ tương đối của vật mục tiêu trong hệ trục của vật mốc tại frame anchor
    const cRel = worldToLocal(targetBoxAnchor.c, refBoxAnchor.c, axRefAnchor);

    // 2. Định hướng tương đối của 3 trục mục tiêu trong hệ trục của vật mốc
    const exRel = [dot(axTgtAnchor.ex, axRefAnchor.ex), dot(axTgtAnchor.ex, axRefAnchor.ey), dot(axTgtAnchor.ex, axRefAnchor.ez)];
    const eyRel = [dot(axTgtAnchor.ey, axRefAnchor.ex), dot(axTgtAnchor.ey, axRefAnchor.ey), dot(axTgtAnchor.ey, axRefAnchor.ez)];
    const ezRel = [dot(axTgtAnchor.ez, axRefAnchor.ex), dot(axTgtAnchor.ez, axRefAnchor.ey), dot(axTgtAnchor.ez, axRefAnchor.ez)];

    // 3. Tính toán vị trí tâm mới tại frame target
    const newCenter = localToWorld(cRel, refBoxTarget.c, axRefTarget);

    // 4. Tính toán hướng 3 trục mới tại frame target
    const newEx = add(scale(axRefTarget.ex, exRel[0]), add(scale(axRefTarget.ey, exRel[1]), scale(axRefTarget.ez, exRel[2])));
    const newEy = add(scale(axRefTarget.ex, eyRel[0]), add(scale(axRefTarget.ey, eyRel[1]), scale(axRefTarget.ez, eyRel[2])));
    const newEz = add(scale(axRefTarget.ex, ezRel[0]), add(scale(axRefTarget.ey, ezRel[1]), scale(axRefTarget.ez, ezRel[2])));

    const newR = axesToEuler({ ex: newEx, ey: newEy, ez: newEz });

    return {
      c: newCenter,
      r: newR,
      s: targetBoxAnchor.s.slice(),
    };
  }

  // Hàm khoảng cách có dấu (Signed Distance Function - SDF) từ điểm cục bộ tới hộp AABB
  function boxSDF(localPoint, halfSize) {
    const qx = Math.abs(localPoint[0]) - halfSize[0];
    const qy = Math.abs(localPoint[1]) - halfSize[1];
    const qz = Math.abs(localPoint[2]) - halfSize[2];

    const ox = Math.max(qx, 0);
    const oy = Math.max(qy, 0);
    const oz = Math.max(qz, 0);
    const outsideDist = Math.sqrt(ox * ox + oy * oy + oz * oz);

    const insideDist = Math.min(Math.max(qx, Math.max(qy, qz)), 0);
    return outsideDist + insideDist;
  }

  // Phân tích điểm LiDAR quanh hộp theo SDF và phát hiện điểm lòi (Overflow Detection)
  function analyzeBoxPointsSDF(xyz, box, opts = {}) {
    if (!xyz || !xyz.length || !box) {
      return { inside: 0, boundary: 0, overflow: 0, maxOverflow: 0, bodyPointsLocal: [] };
    }
    const outerThreshold = opts.outerThreshold ?? 0.15; // Ngưỡng lòi gần (15cm)
    const boundaryShell = opts.boundaryShell ?? 0.03;   // Vỏ ranh giới mép (3cm)
    const filterGround = opts.filterGround !== false;    // Lọc điểm mặt đất
    const groundMargin = opts.groundMargin ?? 0.05;     // Dung sai sát đáy hộp

    const ax = axes(box.r);
    const c = box.c;
    const hx = box.s[0] * 0.5, hy = box.s[1] * 0.5, hz = box.s[2] * 0.5;
    const half = [hx, hy, hz];

    // Bounding radius để lọc nhanh điểm ở xa
    const maxR = Math.sqrt(hx * hx + hy * hy + hz * hz) + outerThreshold + 0.1;
    const maxRSq = maxR * maxR;

    let inside = 0;
    let boundary = 0;
    let overflow = 0;
    let maxOverflow = 0;
    const bodyPointsLocal = []; // Điểm thuộc thân xe (không bao gồm đất) dùng để căn tâm

    const n = xyz.length;
    for (let i = 0; i < n; i += 3) {
      const dx = xyz[i] - c[0];
      const dy = xyz[i + 1] - c[1];
      const dz = xyz[i + 2] - c[2];

      if (dx * dx + dy * dy + dz * dz > maxRSq) continue;

      // Toạ độ cục bộ
      const lx = dx * ax.ex[0] + dy * ax.ex[1] + dz * ax.ex[2];
      const ly = dx * ax.ey[0] + dy * ax.ey[1] + dz * ax.ey[2];
      const lz = dx * ax.ez[0] + dy * ax.ez[1] + dz * ax.ez[2];

      const pLocal = [lx, ly, lz];
      const sdf = boxSDF(pLocal, half);

      // Kiểm tra điểm mặt đất dưới đáy xe
      const isGround = filterGround && (lz < -hz + groundMargin);

      if (sdf <= 0) {
        inside++;
        if (!isGround) {
          bodyPointsLocal.push(pLocal);
        }
      } else if (sdf <= boundaryShell) {
        boundary++;
        if (!isGround) {
          bodyPointsLocal.push(pLocal);
        }
      } else if (sdf <= outerThreshold) {
        // Điểm lòi ra ngoài trong phạm vi d_outer
        if (!isGround) {
          overflow++;
          if (sdf > maxOverflow) maxOverflow = sdf;
          bodyPointsLocal.push(pLocal);
        }
      }
    }

    return {
      inside,
      boundary,
      overflow,
      maxOverflow,
      bodyPointsLocal,
    };
  }

  // Thuật toán Căn tâm thông minh (Centering Optimization) giữ nguyên kích thước chuẩn
  // Gom các điểm lòi về ruột hộp mà KHÔNG kéo phình kích thước (L, W, H)
  function fitCenterToPoints(xyz, box, opts = {}) {
    if (!xyz || !xyz.length || !box) return null;

    const analysis = analyzeBoxPointsSDF(xyz, box, opts);
    const { overflow, maxOverflow, bodyPointsLocal, inside } = analysis;

    // Nếu không có điểm nào hoặc chỉ có rất ít điểm thì không tự dịch
    if (bodyPointsLocal.length < 5) {
      return {
        box: cloneBox(box),
        shifted: false,
        shiftMag: 0,
        overflowBefore: overflow,
        overflowAfter: overflow,
        pointCount: inside,
      };
    }

    // Tính trọng tâm (Centroid) của các điểm thân xe trong hệ trục cục bộ
    let sumX = 0, sumY = 0, sumZ = 0;
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;

    for (const p of bodyPointsLocal) {
      sumX += p[0]; sumY += p[1]; sumZ += p[2];
      if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
      if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2];
    }
    const count = bodyPointsLocal.length;
    const meanLocal = [sumX / count, sumY / count, sumZ / count];
    const midLocal = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];

    // Kết hợp giữa trung bình (mean) và tâm bao (mid) với trọng số 0.6 / 0.4
    let targetLocal = [
      meanLocal[0] * 0.6 + midLocal[0] * 0.4,
      meanLocal[1] * 0.6 + midLocal[1] * 0.4,
      // Trục Z: không dịch chuyển nhiều để tránh lún sàn, chỉ chỉnh nhẹ nếu điểm nóc/đáy lệch
      (meanLocal[2] * 0.5 + midLocal[2] * 0.5) * 0.4,
    ];

    // Giới hạn độ dịch chuyển tối đa (Clamp safe limits)
    // Chiều dài (X) tối đa ±10cm, chiều ngang (Y) tối đa ±8cm, chiều cao (Z) tối đa ±4cm
    const maxShiftX = opts.maxShiftX ?? 0.10;
    const maxShiftY = opts.maxShiftY ?? 0.08;
    const maxShiftZ = opts.maxShiftZ ?? 0.04;

    const clamp = (val, maxVal) => Math.max(-maxVal, Math.min(maxVal, val));
    const dLocal = [
      clamp(targetLocal[0], maxShiftX),
      clamp(targetLocal[1], maxShiftY),
      clamp(targetLocal[2], maxShiftZ),
    ];

    const shiftMag = Math.sqrt(dLocal[0] * dLocal[0] + dLocal[1] * dLocal[1] + dLocal[2] * dLocal[2]);
    if (shiftMag < 0.003) {
      // Dịch chuyển dưới 3mm thì coi như đã ở tâm chuẩn
      return {
        box: cloneBox(box),
        shifted: false,
        shiftMag: 0,
        overflowBefore: overflow,
        overflowAfter: overflow,
        pointCount: inside,
      };
    }

    // Chuyển vector dLocal sang hệ tọa độ thế giới
    const ax = axes(box.r);
    const dWorld = add(
      scale(ax.ex, dLocal[0]),
      add(scale(ax.ey, dLocal[1]), scale(ax.ez, dLocal[2]))
    );

    const newBox = cloneBox(box);
    newBox.c = add(box.c, dWorld);

    // Kiểm tra lại kết quả sau khi dịch
    const newAnalysis = analyzeBoxPointsSDF(xyz, newBox, opts);

    return {
      box: newBox,
      shifted: true,
      shiftMag,
      shiftLocal: dLocal,
      overflowBefore: overflow,
      overflowAfter: newAnalysis.overflow,
      pointCount: newAnalysis.inside,
    };
  }

  // Phân loại chi tiết điểm theo công thức chuẩn của cvat-3d-qc-tool:
  // - R = basePointRadius (mặc định 0.015m tức 1.5cm, nửa hạt 3cm)
  // - innerClip: tâm trong box nhưng -R <= sdf <= 0 (hạt thò mép ra ngoài vách)
  // - boundaryClip: tâm ngoài box nhưng 0 < sdf <= R (hạt cấn vách vào trong)
  // - nearMissed: R < sdf <= outerThreshold (0.15m) (sót điểm ngoài gần vỏ)
  // - safeInside: sdf < -R (lọt hoàn toàn trong ruột)
  function analyzeBoxPointsQC(xyz, box, opts = {}) {
    if (!xyz || !xyz.length || !box) return null;
    const ax = axes(box.r);
    const [hx, hy, hz] = box.s.map((v) => v / 2);
    const c = box.c;
    const filterGround = opts.filterGround ?? true;
    const groundTolerance = opts.groundTolerance ?? 0.05;
    const R = opts.basePointRadius ?? 0.015;
    const outerThreshold = opts.outerThreshold ?? 0.15;

    let safeInside = 0;
    let innerClip = 0;
    let boundaryClip = 0;
    let nearMissed = 0;
    let maxOverflow = 0;
    const innerClipPoints = [];
    const outerPointsNearFaces = {
      '+x': 0, '-x': 0, '+y': 0, '-y': 0, '+z': 0, '-z': 0
    };

    for (let i = 0; i < xyz.length; i += 3) {
      const vx = xyz[i] - c[0], vy = xyz[i + 1] - c[1], vz = xyz[i + 2] - c[2];
      const lx = vx * ax.ex[0] + vy * ax.ex[1] + vz * ax.ex[2];
      const ly = vx * ax.ey[0] + vy * ax.ey[1] + vz * ax.ey[2];
      const lz = vx * ax.ez[0] + vy * ax.ez[1] + vz * ax.ez[2];

      const isGround = filterGround && (lz < -hz + groundTolerance);
      const sdf = boxSDF([lx, ly, lz], [hx, hy, hz]);

      // Thống kê mật độ điểm bên ngoài 6 mặt vách (trong phạm vi 5cm ngoài vỏ)
      if (sdf > 0 && sdf <= 0.05 && !isGround) {
        const qx = Math.abs(lx) - hx;
        const qy = Math.abs(ly) - hy;
        const qz = Math.abs(lz) - hz;
        const maxQ = Math.max(qx, Math.max(qy, qz));
        if (maxQ === qx) {
          if (lx >= 0) outerPointsNearFaces['+x']++;
          else outerPointsNearFaces['-x']++;
        } else if (maxQ === qy) {
          if (ly >= 0) outerPointsNearFaces['+y']++;
          else outerPointsNearFaces['-y']++;
        } else {
          if (lz >= 0) outerPointsNearFaces['+z']++;
          else outerPointsNearFaces['-z']++;
        }
      }

      if (sdf <= 0) {
        if (sdf >= -R) {
          // Inner Clip: tâm trong nhưng hạt biểu diễn 3cm bị vách cắt cấn ra ngoài
          if (!isGround) {
            innerClip++;
            const qx = Math.abs(lx) - hx;
            const qy = Math.abs(ly) - hy;
            const qz = Math.abs(lz) - hz;
            const maxQ = Math.max(qx, Math.max(qy, qz));
            let face = '+x';
            if (maxQ === qx) face = lx >= 0 ? '+x' : '-x';
            else if (maxQ === qy) face = ly >= 0 ? '+y' : '-y';
            else face = lz >= 0 ? '+z' : '-z';

            const need = R + sdf; // cự ly hạt thò ra ngoài vách (> 0 và <= R)
            innerClipPoints.push({ local: [lx, ly, lz], face, sdf, need });
          } else {
            safeInside++;
          }
        } else {
          safeInside++;
        }
      } else if (sdf <= R) {
        if (!isGround) boundaryClip++;
      } else if (sdf <= outerThreshold) {
        if (!isGround) {
          nearMissed++;
          if (sdf > maxOverflow) maxOverflow = sdf;
        }
      }
    }

    return {
      safeInside,
      innerClip,
      boundaryClip,
      nearMissed,
      maxOverflow,
      innerClipPoints,
      outerPointsNearFaces,
      totalInside: safeInside + innerClip,
    };
  }

  // Nới vỏ một lần có chốt khóa và bộ lọc mật độ (Single-Shot Density-Aware Shell Expansion)
  // Giải quyết triệt để lỗi cắt hạt point 3cm mà không bị "hiệu ứng tuyết lở" nuốt điểm ngoài
  function expandShellSingleShot(xyz, box, opts = {}) {
    if (!xyz || !xyz.length || !box) return null;
    const analysis = analyzeBoxPointsQC(xyz, box, opts);
    if (!analysis || analysis.innerClip === 0) {
      return {
        box: cloneBox(box),
        expanded: false,
        reason: 'Không có điểm nào bị cắt mép trong (0 Inner Clip)',
        analysis,
      };
    }

    const R = opts.basePointRadius ?? 0.015;
    const maxDensityThreshold = opts.maxDensityThreshold ?? 15; // Quá 15 điểm bên ngoài vách = vùng dày điểm/chướng ngại vật
    const filterGround = opts.filterGround ?? true;

    // Tìm độ nới cần thiết cho từng mặt vách (+x, -x, +y, -y, +z, -z)
    const needed = { '+x': 0, '-x': 0, '+y': 0, '-y': 0, '+z': 0, '-z': 0 };
    for (const p of analysis.innerClipPoints) {
      if (p.need > needed[p.face]) {
        needed[p.face] = p.need;
      }
    }

    const deltas = { '+x': 0, '-x': 0, '+y': 0, '-y': 0, '+z': 0, '-z': 0 };
    const blockedFaces = [];

    for (const face of ['+x', '-x', '+y', '-y', '+z', '-z']) {
      if (needed[face] <= 0) continue;
      // Nếu là mặt đáy -z và filterGround bật thì không nới xuống đất
      if (face === '-z' && filterGround) {
        blockedFaces.push({ face, reason: 'Mặt đáy (chống nuốt mặt đất)' });
        continue;
      }
      // Kiểm tra mật độ điểm bên ngoài mặt này
      const outerCount = analysis.outerPointsNearFaces[face] || 0;
      if (outerCount >= maxDensityThreshold) {
        blockedFaces.push({ face, reason: `Vùng điểm ngoài dày đặc (${outerCount} pts) - bảo vệ biên` });
        continue;
      }
      // Nới đúng lượng cần thiết (tối đa bằng bán kính hạt R = 1.5cm + 2mm đệm an toàn)
      deltas[face] = Math.min(R + 0.002, Math.max(0, needed[face]));
    }

    const deltaX = deltas['+x'] + deltas['-x'];
    const deltaY = deltas['+y'] + deltas['-y'];
    const deltaZ = deltas['+z'] + deltas['-z'];

    if (deltaX === 0 && deltaY === 0 && deltaZ === 0) {
      return {
        box: cloneBox(box),
        expanded: false,
        reason: 'Các mặt bị cắt điểm đều nằm ở vùng dày điểm hoặc mặt đất',
        blockedFaces,
        analysis,
      };
    }

    const ax = axes(box.r);
    // Tính tâm mới sau khi nới không đều các mặt
    const shiftLocalX = (deltas['+x'] - deltas['-x']) * 0.5;
    const shiftLocalY = (deltas['+y'] - deltas['-y']) * 0.5;
    const shiftLocalZ = (deltas['+z'] - deltas['-z']) * 0.5;

    const shiftWorld = add(
      scale(ax.ex, shiftLocalX),
      add(scale(ax.ey, shiftLocalY), scale(ax.ez, shiftLocalZ))
    );

    const newBox = cloneBox(box);
    newBox.c = add(box.c, shiftWorld);
    newBox.s = [box.s[0] + deltaX, box.s[1] + deltaY, box.s[2] + deltaZ];

    const afterAnalysis = analyzeBoxPointsQC(xyz, newBox, opts);

    return {
      box: newBox,
      expanded: true,
      deltaSize: [deltaX, deltaY, deltaZ],
      shiftWorld,
      innerClipBefore: analysis.innerClip,
      innerClipAfter: afterAnalysis.innerClip,
      blockedFaces,
      analysis: afterAnalysis,
    };
  }

  SP.geom = {
    pointsToBox, boxToPoints, cloneBox, axes, axesToEuler, rotateLocal, quickFlipHeading,
    dot, add, sub, scale, cross, norm, normalize, worldToLocal, localToWorld, boxCorners, BOX_EDGES,
    resizeKeepBottom, resizeKeepAnchor, getBoxLocalExtents, poseFromBox, invertRigidPose, composeRigidPose,
    estimateGround, snapToGround, countPointsInsideBox, getPointsInsideBox, transformPointsBetweenBoxes,
    transferStaticBox, boxSDF, analyzeBoxPointsSDF, analyzeBoxPointsQC, fitCenterToPoints, expandShellSingleShot,
    estimateGroundTerrain, snapToGroundTerrain,
    fitSpatialTerrainPlane, applySpatialPlaneToBox, snapObjectsToSpatialGround,
  };
})();
