/******/ (() => { // webpackBootstrap
/******/ 	"use strict";
/******/ 	// The require scope
/******/ 	const __webpack_require__ = {};
/******/ 	
/************************************************************************/
/******/ 	/* webpack/runtime/make namespace object */
/******/ 	// define __esModule on exports
/******/ 	__webpack_require__.r = (exports) => {
/******/ 		Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });
/******/ 		Object.defineProperty(exports, '__esModule', { value: true });
/******/ 	};
/******/ 	
/************************************************************************/
let __webpack_exports__ = {};
/*!*********************************!*\
  !*** ./src/workers/qcWorker.ts ***!
  \*********************************/
__webpack_require__.r(__webpack_exports__);
// ============================================================================
// PointDriven – QC & Interpolation Web Worker
// ============================================================================
// Runs heavy computations OFF the main thread so the UI never freezes.
// All data lives in RAM (transferred via postMessage); nothing is written to disk.
// ============================================================================
// ---- Utility helpers (pure math, no side‑effects) -------------------------
/** Euclidean distance from sensor origin (0,0,0) to cuboid centre */
function distanceFromOrigin(c) {
    return Math.sqrt(c.x * c.x + c.y * c.y + c.z * c.z);
}
/** Linear interpolation between two numbers */
function lerp(a, b, t) {
    return a + (b - a) * t;
}
/**
 * Count how many points (flat xyz array) fall inside an axis‑aligned
 * bounding box around the cuboid.  Rotation is ignored for speed –
 * this is a fast "good‑enough" heuristic for QC checks.
 */
function countPointsInAABB(c, pts) {
    const hw = c.width / 2;
    const hh = c.height / 2;
    const hl = c.length / 2;
    const xMin = c.x - hw, xMax = c.x + hw;
    const yMin = c.y - hh, yMax = c.y + hh;
    const zMin = c.z - hl, zMax = c.z + hl;
    let count = 0;
    for (let i = 0; i < pts.length; i += 3) {
        const px = pts[i], py = pts[i + 1], pz = pts[i + 2];
        if (px >= xMin && px <= xMax && py >= yMin && py <= yMax && pz >= zMin && pz <= zMax) {
            count++;
        }
    }
    return count;
}
// ---- Message handler ------------------------------------------------------
const ctx = self;
ctx.onmessage = (ev) => {
    const msg = ev.data;
    switch (msg.type) {
        // ----- QC filter: flag cuboids that violate rules -----
        case 'QC_FILTER': {
            const flagged = [];
            for (const c of msg.cuboids) {
                if (msg.filters.distanceEnabled && distanceFromOrigin(c) > msg.filters.distance) {
                    flagged.push(c.id);
                }
                if (msg.filters.pointCountEnabled && c.pointCount !== undefined && c.pointCount < msg.filters.pointCount) {
                    flagged.push(c.id);
                }
            }
            // deduplicate
            const unique = [...new Set(flagged)];
            ctx.postMessage({ type: 'QC_RESULT', flaggedIds: unique });
            break;
        }
        // ----- Multi‑frame linear interpolation -----
        case 'INTERPOLATE': {
            const { startCuboid, endCuboid, frameIds } = msg;
            const total = frameIds.length;
            const interpolated = frameIds.map((fid, idx) => {
                const t = total > 1 ? idx / (total - 1) : 0;
                return {
                    id: startCuboid.id,
                    label: startCuboid.label,
                    frameId: fid,
                    x: lerp(startCuboid.x, endCuboid.x, t),
                    y: lerp(startCuboid.y, endCuboid.y, t),
                    z: lerp(startCuboid.z, endCuboid.z, t),
                    width: lerp(startCuboid.width, endCuboid.width, t),
                    height: lerp(startCuboid.height, endCuboid.height, t),
                    length: lerp(startCuboid.length, endCuboid.length, t),
                    rotX: lerp(startCuboid.rotX, endCuboid.rotX, t),
                    rotY: lerp(startCuboid.rotY, endCuboid.rotY, t),
                    rotZ: lerp(startCuboid.rotZ, endCuboid.rotZ, t),
                };
            });
            ctx.postMessage({ type: 'INTERPOLATE_RESULT', interpolated });
            break;
        }
        // ----- Batch resize across multiple frames -----
        case 'BATCH_RESIZE': {
            const { cuboids, delta } = msg;
            const resized = cuboids.map(c => ({
                ...c,
                width: c.width + (delta.dw ?? 0),
                height: c.height + (delta.dh ?? 0),
                length: c.length + (delta.dl ?? 0),
            }));
            ctx.postMessage({ type: 'BATCH_RESIZE_RESULT', resized });
            break;
        }
        // ----- Count points inside a cuboid AABB -----
        case 'COUNT_POINTS_IN_CUBOID': {
            const count = countPointsInAABB(msg.cuboid, msg.points);
            ctx.postMessage({ type: 'POINT_COUNT_RESULT', cuboidId: msg.cuboid.id, count });
            break;
        }
        default:
            break;
    }
};


/******/ })()
;
//# sourceMappingURL=src_workers_qcWorker_ts.point-driven.bundle.js.map