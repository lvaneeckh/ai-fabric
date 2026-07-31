// Animated ECN / PFC / DCQCN walkthrough for the QoS chapter.
// Builds a self-contained SVG scene inside #qos-anim: a sender NIC, a switch
// egress queue (buffer bar with ECN/PFC thresholds) and a receiver NIC. A
// small fluid simulation drives the queue depth; packets, CNPs and PAUSE
// frames are drawn as they cross the links. No dependencies.
(function () {
  "use strict";

  var SVGNS = "http://www.w3.org/2000/svg";

  // --- geometry -----------------------------------------------------------
  var VIEW_W = 860, VIEW_H = 340;
  var DATA_Y = 132;            // sender-1 → switch → receiver primary lane
  var DATA_Y2 = 268;           // sender-2 → switch incast lane
  var RETURN_Y = 200;          // right-to-left CNP / PAUSE lane
  var SENDER = { x: 24, y: 99, w: 140, h: 66 };    // primary sender, center y 132
  var SENDER2 = { x: 24, y: 235, w: 140, h: 66 };  // incast sender, center y 268
  var SWITCH = { x: 375, y: 58, w: 130, h: 242 };
  var RECEIVER = { x: 690, y: 99, w: 140, h: 66 };
  var BAR = { x: 397, w: 48, top: 104, bottom: 292 }; // queue bar, fills upward

  // --- tunables (normalized: rates are fractions of line rate) -------------
  var SERVICE_RATE = 0.6;      // egress drain rate
  var FILL_GAIN = 0.3;         // queue integration gain
  var ECN_MIN = 0.2, ECN_MAX = 0.8, PFC_ON = 0.9, PFC_OFF = 0.6;
  var LOOP_T = 32;             // seconds per scenario loop

  function offeredLoad(t) {
    if (t < 7) return 0.45;    // steady state
    if (t < 17) return 1.0;    // congestion: DCQCN equilibrium
    if (t < 23) return 0.6;    // burst adds on top (see burstLoad)
    return 0.45;               // recovery
  }
  function burstLoad(t) { return t >= 17 && t < 23 ? 1.3 : 0; }

  // Named phases of the loop. `start` is the seek time (seconds into the loop);
  // `queue`/`cap` seed a representative state so jumping in shows the phase
  // straight away instead of building up from empty.
  var PHASES = [
    { id: "steady",   label: "Steady state", start: 0,  queue: 0.05, cap: 1.0 },
    { id: "ecn",      label: "ECN + DCQCN",  start: 7,  queue: 0.35, cap: 0.75 },
    { id: "incast",   label: "Incast burst", start: 17, queue: 0.72, cap: 0.55 },
    { id: "recovery", label: "Recovery",     start: 23, queue: 0.55, cap: 0.6 }
  ];
  function phaseIndexAt(t) {
    var idx = 0;
    for (var i = 0; i < PHASES.length; i++) if (t >= PHASES[i].start) idx = i;
    return idx;
  }

  function svgEl(tag, attrs, parent) {
    var n = document.createElementNS(SVGNS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function htmlEl(tag, cls, parent, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  function barY(fill) { return BAR.bottom - fill * (BAR.bottom - BAR.top); }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function nodeBox(svg, box, title, subtitle) {
    var g = svgEl("g", { class: "qa-node" }, svg);
    svgEl("rect", { x: box.x, y: box.y, width: box.w, height: box.h, rx: 8, class: "qa-node-rect" }, g);
    svgEl("text", { x: box.x + box.w / 2, y: box.y + 22, class: "qa-node-title", "text-anchor": "middle" }, g)
      .textContent = title;
    svgEl("text", { x: box.x + box.w / 2, y: box.y + 40, class: "qa-node-sub", "text-anchor": "middle" }, g)
      .textContent = subtitle;
    return g;
  }

  function init(root) {
    // ---- controls --------------------------------------------------------
    // One row: playback buttons on the left, phase jumps grouped on the right.
    var controls = htmlEl("div", "qa-controls", root);

    var playback = htmlEl("div", "qa-btn-group", controls);
    var playBtn = htmlEl("button", "qa-btn", playback, "Pause");
    playBtn.type = "button";
    var restartBtn = htmlEl("button", "qa-btn", playback, "Restart");
    restartBtn.type = "button";

    var phaseBar = htmlEl("div", "qa-phases", controls);
    htmlEl("span", "qa-phases-label", phaseBar, "Jump to phase:");
    var phaseBtns = PHASES.map(function (ph) {
      var b = htmlEl("button", "qa-btn qa-phase-btn", phaseBar, ph.label);
      b.type = "button";
      b.addEventListener("click", function () { seek(ph); });
      return b;
    });

    // ---- scene -----------------------------------------------------------
    var svg = svgEl("svg", {
      viewBox: "0 0 " + VIEW_W + " " + VIEW_H,
      role: "img",
      "aria-label": "Animation of two senders creating incast onto one switch queue, with ECN CE-marking, CNP feedback and PFC pause frames"
    }, root);

    // lanes
    svgEl("line", { x1: SENDER.x + SENDER.w, y1: DATA_Y, x2: RECEIVER.x, y2: DATA_Y, class: "qa-lane" }, svg);
    svgEl("line", { x1: SENDER2.x + SENDER2.w, y1: DATA_Y2, x2: SWITCH.x, y2: DATA_Y2, class: "qa-lane" }, svg);
    svgEl("line", { x1: SENDER.x + SENDER.w, y1: RETURN_Y, x2: RECEIVER.x, y2: RETURN_Y, class: "qa-lane" }, svg);
    svgEl("text", { x: 265, y: DATA_Y - 12, class: "qa-lane-label", "text-anchor": "middle" }, svg)
      .textContent = "RoCEv2 data →";
    svgEl("text", { x: 265, y: DATA_Y2 - 12, class: "qa-lane-label", "text-anchor": "middle" }, svg)
      .textContent = "incast burst →";
    svgEl("text", { x: 265, y: RETURN_Y + 20, class: "qa-lane-label", "text-anchor": "middle" }, svg)
      .textContent = "← CNP / PFC PAUSE";

    // nodes
    var senderG = nodeBox(svg, SENDER, "Sender NIC", "DCQCN reaction point");
    var sender2G = nodeBox(svg, SENDER2, "Sender NIC 2", "bursts in during incast");
    nodeBox(svg, SWITCH, "Switch", "egress queue (fc3)");
    nodeBox(svg, RECEIVER, "Receiver NIC", "CE → CNP");

    // per-sender TX-rate meters
    function txMeterFor(box) {
      svgEl("text", { x: box.x + 15, y: box.y + 52, class: "qa-node-sub" }, svg).textContent = "TX rate";
      svgEl("rect", { x: box.x + 62, y: box.y + 44, width: 62, height: 9, rx: 4.5, class: "qa-meter-track" }, svg);
      return svgEl("rect", { x: box.x + 62, y: box.y + 44, width: 0, height: 9, rx: 4.5, class: "qa-meter-fill" }, svg);
    }
    var txMeter = txMeterFor(SENDER);
    var txMeter2 = txMeterFor(SENDER2);

    // queue bar with thresholds
    svgEl("rect", { x: BAR.x, y: BAR.top, width: BAR.w, height: BAR.bottom - BAR.top, rx: 4, class: "qa-meter-track" }, svg);
    // headroom band (above PFC threshold)
    svgEl("rect", { x: BAR.x, y: BAR.top, width: BAR.w, height: barY(PFC_ON) - BAR.top, class: "qa-headroom" }, svg);
    var queueFill = svgEl("rect", { x: BAR.x + 2, y: BAR.bottom, width: BAR.w - 4, height: 0, class: "qa-queue-fill" }, svg);
    [[ECN_MIN, "20% ECN"], [ECN_MAX, "80% ECN"], [PFC_ON, "90% PFC"]].forEach(function (th) {
      var y = barY(th[0]);
      svgEl("line", { x1: BAR.x - 4, y1: y, x2: BAR.x + BAR.w + 4, y2: y, class: "qa-threshold" }, svg);
      svgEl("text", { x: BAR.x + BAR.w + 8, y: y + 4, class: "qa-threshold-label" }, svg).textContent = th[1];
    });
    var queuePct = svgEl("text", { x: BAR.x + BAR.w / 2, y: BAR.bottom + 20, class: "qa-node-sub", "text-anchor": "middle" }, svg);

    var packetLayer = svgEl("g", {}, svg);

    // ---- stats & legend ----------------------------------------------------
    var stats = htmlEl("div", "qa-stats", root);
    function stat(label) {
      var tile = htmlEl("div", "qa-stat", stats);
      var value = htmlEl("span", "qa-stat-value", tile, "0");
      htmlEl("span", "qa-stat-label", tile, label);
      return value;
    }
    var ceStat = stat("CE-marked"), cnpStat = stat("CNPs sent"), pauseStat = stat("PAUSE frames");

    var legend = htmlEl("div", "qa-legend", root);
    [["qa-c-data", "RoCEv2 data"], ["qa-c-ce", "ECN CE-marked"], ["qa-c-cnp", "CNP"], ["qa-c-pause", "PFC PAUSE"]]
      .forEach(function (item) {
        var chip = htmlEl("span", "qa-chip", legend);
        htmlEl("i", "qa-dot " + item[0], chip);
        chip.appendChild(document.createTextNode(item[1]));
      });

    // ---- state -------------------------------------------------------------
    var st;
    function reset() {
      if (st) st.movers.forEach(function (m) { m.node.remove(); });
      st = {
        t: 0, queue: 0, cap: 1, lastCnp: -10, lastCnpSpawn: -10,
        paused: false, pauseInFlight: false,
        spawnAcc: 0, spawnAcc2: 0, egressAcc: 0, phaseShown: -1,
        ce: 0, cnp: 0, pause: 0, movers: []
      };
      ceStat.textContent = cnpStat.textContent = pauseStat.textContent = "0";
    }

    // Jump straight to a phase, seeding a representative queue/rate state.
    function seek(phase) {
      reset();
      st.t = phase.start;
      st.queue = phase.queue;
      st.cap = phase.cap;
      st.lastCnp = st.lastCnpSpawn = phase.start - 1;
      setPlaying(true);
    }

    function addMover(kind, fromX, toX, y, dur, onArrive) {
      var node;
      if (kind === "pause") {
        node = svgEl("g", { class: "qa-pause-frame" }, packetLayer);
        svgEl("rect", { x: -26, y: -10, width: 52, height: 20, rx: 4 }, node);
        svgEl("text", { x: 0, y: 4, "text-anchor": "middle" }, node).textContent = "PAUSE";
      } else if (kind === "cnp") {
        node = svgEl("rect", { width: 11, height: 11, class: "qa-pkt-cnp", transform: "rotate(45)" }, packetLayer);
        node = (function () { // wrap so we can translate the group, not fight rotate()
          var g = svgEl("g", {}, packetLayer);
          g.appendChild(node);
          node.setAttribute("x", -5.5); node.setAttribute("y", -5.5);
          return g;
        })();
      } else {
        node = svgEl("rect", {
          x: -9, y: -6, width: 18, height: 12, rx: 3,
          class: kind === "ce" ? "qa-pkt-ce" : "qa-pkt-data"
        }, packetLayer);
      }
      st.movers.push({ node: node, fromX: fromX, toX: toX, y: y, dur: dur, p: 0, onArrive: onArrive });
    }

    function spawnCnp() {
      st.cnp++; cnpStat.textContent = st.cnp;
      addMover("cnp", RECEIVER.x, SENDER.x + SENDER.w, RETURN_Y, 1.5, function () {
        st.cap = Math.max(0.22, st.cap * 0.72); // DCQCN rate cut
        st.lastCnp = st.t;
      });
    }

    // ---- simulation step ---------------------------------------------------
    function step(dt) {
      st.t += dt;
      var t = st.t % LOOP_T;

      // DCQCN rate recovery once CNPs go quiet
      if (st.t - st.lastCnp > 0.7) st.cap = Math.min(1, st.cap + 0.055 * dt);

      var controlled = Math.min(offeredLoad(t), st.cap);
      // split the offered load by source: sender 1 (DCQCN-controlled) plus the
      // incast sender that only fires during the burst window.
      var primaryFlow = st.paused ? 0 : controlled;
      var incastFlow = st.paused ? 0 : burstLoad(t);
      var inflow = primaryFlow + incastFlow;

      // queue integration
      st.queue = clamp(st.queue + (inflow - SERVICE_RATE) * FILL_GAIN * dt, 0, 1);

      // PFC state machine
      if (!st.paused && !st.pauseInFlight && st.queue >= PFC_ON) {
        st.pauseInFlight = true;
        st.pause++; pauseStat.textContent = st.pause;
        addMover("pause", SWITCH.x, SENDER.x + SENDER.w, RETURN_Y, 0.8, function () {
          st.paused = true; st.pauseInFlight = false;
        });
      }
      if (st.paused && st.queue <= PFC_OFF) st.paused = false; // pause quanta expire

      // ingress packet spawns: sender 1 on the primary lane…
      if (primaryFlow > 0.01) {
        st.spawnAcc += primaryFlow * dt;
        if (st.spawnAcc >= 0.22) {
          st.spawnAcc = 0;
          addMover("data", SENDER.x + SENDER.w, SWITCH.x, DATA_Y, 0.9);
        }
      }
      // …and the incast sender on its own lane, only while it is bursting.
      if (incastFlow > 0.01) {
        st.spawnAcc2 += incastFlow * dt;
        if (st.spawnAcc2 >= 0.18) {
          st.spawnAcc2 = 0;
          addMover("data", SENDER2.x + SENDER2.w, SWITCH.x, DATA_Y2, 0.9);
        }
      }
      // egress packet spawns (CE-marked with WRED-slope probability)
      var egress = st.queue > 0.02 ? SERVICE_RATE : Math.min(inflow, SERVICE_RATE);
      if (egress > 0.01) {
        st.egressAcc += egress * dt;
        if (st.egressAcc >= 0.22) {
          st.egressAcc = 0;
          var pMark = clamp((st.queue - ECN_MIN) / (ECN_MAX - ECN_MIN), 0, 1);
          var marked = Math.random() < pMark;
          if (marked) { st.ce++; ceStat.textContent = st.ce; }
          addMover(marked ? "ce" : "data", SWITCH.x + SWITCH.w, RECEIVER.x, DATA_Y, 0.9, marked ? function () {
            if (st.t - st.lastCnpSpawn > 0.4) { st.lastCnpSpawn = st.t; spawnCnp(); }
          } : null);
        }
      }

      // advance movers
      for (var i = st.movers.length - 1; i >= 0; i--) {
        var m = st.movers[i];
        m.p += dt / m.dur;
        if (m.p >= 1) {
          m.node.remove();
          st.movers.splice(i, 1);
          if (m.onArrive) m.onArrive();
        } else {
          var x = m.fromX + (m.toX - m.fromX) * m.p;
          m.node.setAttribute("transform", "translate(" + x.toFixed(1) + " " + m.y + ")");
        }
      }

      // paint meters
      var qy = barY(st.queue);
      queueFill.setAttribute("y", qy);
      queueFill.setAttribute("height", Math.max(0, BAR.bottom - qy));
      queueFill.setAttribute("class", "qa-queue-fill" +
        (st.queue >= PFC_ON ? " qa-q-crit" : st.queue >= ECN_MIN ? " qa-q-mark" : ""));
      queuePct.textContent = Math.round(st.queue * 100) + "% full";
      txMeter.setAttribute("width", (62 * clamp(primaryFlow, 0, 1)).toFixed(1));
      txMeter2.setAttribute("width", (62 * clamp(incastFlow, 0, 1)).toFixed(1));
      senderG.setAttribute("class", "qa-node" + (st.paused ? " qa-paused" : ""));
      sender2G.setAttribute("class", "qa-node qa-incast" +
        (st.paused ? " qa-paused" : incastFlow > 0.01 ? " qa-active" : " qa-idle"));

      var pi = phaseIndexAt(t);
      if (pi !== st.phaseShown) {
        st.phaseShown = pi;
        phaseBtns.forEach(function (b, i) { b.classList.toggle("qa-phase-active", i === pi); });
      }
    }

    // ---- run loop ----------------------------------------------------------
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var playing = !reduced;
    var last = null;
    function frame(now) {
      if (last !== null && playing) step(Math.min((now - last) / 1000, 0.05));
      last = now;
      requestAnimationFrame(frame);
    }
    function setPlaying(p) {
      playing = p;
      playBtn.textContent = p ? "Pause" : "Play";
    }
    playBtn.addEventListener("click", function () { setPlaying(!playing); });
    restartBtn.addEventListener("click", function () { reset(); setPlaying(true); });

    reset();
    setPlaying(playing);
    requestAnimationFrame(frame);
  }

  function boot() {
    var root = document.getElementById("qos-anim");
    if (root && !root.dataset.qaReady) {
      root.dataset.qaReady = "1";
      root.textContent = ""; // drop the <noscript> fallback text node
      init(root);
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
