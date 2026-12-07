/* Concept A — Industrial Digital Twin: technical side-elevation drawings.
   One drawing per vehicle `kind` in the sample data, all in a 720 x 280 box, ground at y = 262,
   front of the vehicle facing right. Each drawing exposes anchor points for the fitted equipment
   (GPS, Dashcam, AI camera, weight sensor, PWAS). Also: tiny "yard" glyphs (32 x 16) per kind,
   and the equipment glyphs drawn at the anchors. Pure strings, no network. */
(function (g) {
  "use strict";

  var GROUND = 262;

  function p(d, cls) { return '<path class="' + (cls || "bl") + '" d="' + d + '"/>'; }
  function wheel(cx, cy, r) {
    var s = '<g class="wheel"><circle class="tire" cx="' + cx + '" cy="' + cy + '" r="' + r + '"/>' +
      '<circle class="dl" cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.64).toFixed(1) + '"/>' +
      '<circle class="dl" cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.2).toFixed(1) + '"/>';
    for (var k = 0; k < 6; k++) {
      var an = (k * 60 + 30) * Math.PI / 180;
      s += '<circle class="bolt" cx="' + (cx + Math.cos(an) * r * 0.42).toFixed(1) + '" cy="' + (cy + Math.sin(an) * r * 0.42).toFixed(1) + '" r="1.3"/>';
    }
    return s + "</g>";
  }
  function windows(x0, y0, y1, n, w, gap) {
    var s = "";
    for (var i = 0; i < n; i++) { var x = x0 + i * (w + gap); s += p("M" + x + " " + y0 + " H" + (x + w) + " V" + y1 + " H" + x + " Z", "dl glass"); }
    return s;
  }

  var K = {};

  // ---------------------------------------------------------------- TRUCK (tractor head)
  K.truck = {
    label: "Tractor head",
    extent: [58, 684],
    svg: function () {
      return [
        p("M70 176 H664 V192 H70 Z", "bl solid"),                                   // chassis rails
        p("M64 168 H72 V202 H64 Z", "dl"),                                          // rear light bar
        p("M172 176 L180 158 H300 L308 176 Z", "bl solid"),                         // fifth wheel
        p("M226 158 V168 M254 158 V168 M240 158 V172", "dl"),
        p("M136 182 Q136 166 152 166 H330 Q344 166 344 182", "bl"),                 // tandem mudguard
        p("M360 180 H468 Q474 180 474 186 V214 Q474 220 468 220 H360 Q354 220 354 214 V186 Q354 180 360 180 Z", "bl solid"), // fuel tank
        p("M372 180 V220 M456 180 V220 M362 172 h10 v8", "dl"),
        p("M456 196 V24 Q456 18 462 18 Q468 18 468 24 V196", "bl solid"),           // exhaust stack
        p("M470 196 V52 Q470 44 478 44 H636 Q644 44 647 52 L670 118 Q673 125 673 133 V196 H632 A52 52 0 0 0 528 196 Z", "bl solid"), // cab
        p("M478 44 L502 10 H622 Q632 10 634 20 L638 44", "bl solid"),               // roof deflector / sleeper
        p("M512 16 H618 M488 34 H632", "dl"),
        p("M500 60 H614 L640 122 V178 H500 Z", "dl"),                               // door
        p("M508 68 H608 L628 114 H508 Z", "dl glass"),                              // door window
        p("M650 58 L670 112", "dl"),                                                // windscreen edge
        p("M478 60 V180 M486 70 h8 M486 78 h8 M486 86 h8", "dl"),                   // sleeper side
        p("M512 132 h18", "dl"),
        p("M662 132 V184 M666 140 h6 M666 150 h6 M666 160 h6 M666 170 h6", "dl"),   // grille
        p("M636 184 H680 V208 H636 Z", "bl solid"),                                 // bumper
        p("M672 66 H682 V104 H676", "dl"),                                          // mirror
        p("M482 204 H520 M482 216 H520", "dl"),                                     // steps
        wheel(196, 222, 40), wheel(288, 222, 40), wheel(580, 222, 40),
      ].join("");
    },
    anchors: { gps: [626, 134], dashcam: [650, 62], ai: [622, 72], weight: [242, 196], pwas: [560, 10] },
  };

  // ---------------------------------------------------------------- PICKUP (double cab)
  K.pickup = {
    label: "Pickup D/C",
    extent: [64, 664],
    svg: function () {
      return [
        p("M64 204 V140 H330 L334 82 Q336 72 346 72 H470 Q480 72 486 78 L548 136 L640 146 Q656 148 660 160 V200 Q660 210 650 210 H586 A46 46 0 0 0 494 210 H216 A46 46 0 0 0 124 210 H70 Q64 210 64 204 Z", "bl solid"),
        p("M330 140 V204 M70 152 H324", "dl"),                                      // bed / cab gap, bed rail
        p("M342 84 H404 V128 H338 Z", "dl glass"),                                  // rear door window
        p("M412 84 H468 L510 128 H412 Z", "dl glass"),                              // front door window
        p("M408 76 V204 M516 134 V172", "dl"),                                      // pillars / door edges
        p("M372 142 h14 M440 142 h14", "dl"),
        p("M336 160 H640", "dl"),                                                   // body crease
        p("M636 152 H656 V164 H640 Z", "dl"),                                       // headlight
        p("M652 170 V198 M644 200 H664", "dl"),
        p("M500 114 h12 v12 h-12 Z", "dl"),                                         // mirror
        p("M64 150 h6 v20 h-6", "dl"),
        wheel(170, 226, 36), wheel(540, 226, 36),
      ].join("");
    },
    anchors: { gps: [528, 132], dashcam: [494, 88], ai: [470, 96], weight: [170, 200], pwas: [420, 72] },
  };

  // ---------------------------------------------------------------- SUV
  K.suv = {
    label: "SUV",
    extent: [58, 664],
    svg: function () {
      return [
        p("M66 204 V100 Q66 70 92 66 H452 Q466 66 474 74 L536 134 L632 144 Q656 148 660 164 V198 Q660 208 650 208 H578 A48 48 0 0 0 482 208 H218 A48 48 0 0 0 122 208 H74 Q66 208 66 204 Z", "bl solid"),
        p("M84 78 H176 V126 H78 V90 Q78 80 84 78 Z", "dl glass"),
        p("M188 78 H304 V126 H188 Z", "dl glass"),
        p("M316 78 H446 L492 126 H316 Z", "dl glass"),
        p("M182 72 V196 M310 72 V204 M500 132 V170", "dl"),
        p("M74 152 H650", "dl"),
        p("M226 144 h14 M352 144 h14", "dl"),
        p("M100 60 H440 M120 60 v6 M420 60 v6", "dl"),                              // roof rails
        p("M634 154 h20 v12 h-18 Z", "dl"),
        p("M58 118 h8 v58 h-8 Z", "dl"),                                            // spare wheel
        p("M486 114 h12 v12 h-12 Z", "dl"),
        wheel(170, 224, 38), wheel(530, 224, 38),
      ].join("");
    },
    anchors: { gps: [516, 132], dashcam: [472, 82], ai: [450, 92], weight: [170, 198], pwas: [300, 64] },
  };

  // ---------------------------------------------------------------- BUS (30-seat)
  K.bus = {
    label: "Bus 30-seat",
    extent: [54, 670],
    svg: function () {
      return [
        p("M54 206 V64 Q54 46 72 46 H632 Q656 46 662 64 L670 130 V206 Q670 214 662 214 H591 A46 46 0 0 0 499 214 H206 A46 46 0 0 0 114 214 H62 Q54 214 54 206 Z", "bl solid"),
        windows(72, 68, 124, 7, 62, 7),
        p("M584 64 H628 V206 H584 Z M606 64 V206", "dl"),                           // folding door
        p("M590 72 H602 V124 H590 Z M610 72 H622 V124 H610 Z", "dl glass"),
        p("M636 58 L656 62 L664 126 H636 Z", "dl glass"),                           // windscreen
        p("M58 140 H580 M58 188 H584", "dl"),
        p("M64 152 h6 v22 h-6", "dl"),
        p("M652 150 h14 v12 h-14 Z", "dl"),
        p("M664 60 h10 v34 h-6", "dl"),
        wheel(160, 226, 36), wheel(545, 226, 36),
      ].join("");
    },
    anchors: { gps: [646, 140], dashcam: [648, 70], ai: [624, 76], weight: [160, 200], pwas: [360, 46] },
  };

  // ---------------------------------------------------------------- TANKER (rigid, water 18 m3)
  K.tanker = {
    label: "Water tanker",
    extent: [56, 670],
    svg: function () {
      return [
        p("M60 182 H520 V196 H60 Z", "bl solid"),                                   // chassis
        p("M110 70 H460 A40 53 0 0 1 460 176 H110 A40 53 0 0 1 110 70 Z", "bl solid"), // tank
        p("M180 70 V176 M290 70 V176 M400 70 V176", "dl"),
        p("M200 70 v-10 h40 v10 M320 70 v-10 h40 v10", "dl"),                       // manholes
        p("M120 52 H470 M140 52 V66 M260 52 V64 M380 52 V64 M460 52 V66", "dl"),     // walkway rail
        p("M70 150 h-12 v16 h12", "dl"),                                            // outlet valve
        p("M120 184 Q120 170 134 170 H294 Q308 170 308 184", "bl"),                 // mudguard
        p("M520 196 V64 Q520 56 528 56 H640 Q656 56 660 70 L668 128 V196 H638 A48 48 0 0 0 542 196 Z", "bl solid"), // cab-over
        p("M530 62 H634 V146 H530 Z", "dl"),
        p("M538 70 H626 V114 H538 Z", "dl glass"),
        p("M642 66 L656 72 L662 124 H646 Z", "dl glass"),
        p("M656 140 V188 M646 186 H674 V202 H646", "dl"),
        p("M664 70 h12 v30 h-6", "dl"),
        wheel(170, 224, 38), wheel(256, 224, 38), wheel(590, 224, 38),
      ].join("");
    },
    anchors: { gps: [636, 132], dashcam: [650, 74], ai: [624, 82], weight: [213, 200], pwas: [590, 56] },
  };

  // ---------------------------------------------------------------- HEAVY (sideboom pipelayer, crawler)
  K.heavy = {
    label: "Sideboom",
    extent: [86, 576],
    svg: function () {
      var rollers = "", shoes = "";
      for (var i = 0; i < 5; i++) rollers += '<circle class="dl" cx="' + (190 + i * 62) + '" cy="248" r="10"/>';
      for (var x = 124; x < 520; x += 14) shoes += "M" + x + " 262 v-4 ";
      return [
        p("M120 196 H520 A33 33 0 0 1 520 262 H120 A33 33 0 0 1 120 196 Z", "bl solid"), // track
        p(shoes, "dl"),
        '<circle class="bl" cx="122" cy="229" r="24"/><circle class="dl" cx="122" cy="229" r="8"/>',
        '<circle class="bl" cx="518" cy="229" r="26"/><circle class="dl" cx="518" cy="229" r="10"/>',
        rollers,
        p("M140 196 V138 Q140 130 148 130 H240 V196 Z", "bl solid"),                // winch / drawworks
        '<circle class="dl" cx="188" cy="164" r="18"/><circle class="dl" cx="188" cy="164" r="6"/>',
        p("M380 196 V126 Q380 118 388 118 H556 Q566 118 568 128 L576 196 Z", "bl solid"), // engine hood
        p("M562 132 V190 M400 132 H550 M400 146 H550", "dl"),
        p("M470 118 V90 H480 V118", "bl solid"),                                    // exhaust
        p("M240 196 V48 Q240 40 248 40 H352 Q360 40 360 48 V196 Z", "bl solid"),    // ROPS cab
        p("M232 32 H368 V40 H232 Z", "bl solid"),
        p("M252 54 H348 V128 H252 Z", "dl glass"),
        p("M300 54 V128 M262 150 h16", "dl"),
        p("M206 190 L98 14 M232 190 L112 10", "bl"),                                // boom rails
        p("M210 184 L114 30 M196 160 L130 56 M184 140 L118 36 M172 120 L106 18 M218 156 L144 46", "dl"),
        p("M104 12 L246 40", "dl"),                                                 // boom line
        p("M104 14 V150", "dl"),
        p("M96 150 h16 v22 h-16 Z", "bl solid"),                                    // hook block
        p("M104 172 v6 q0 8 -7 8", "dl"),
      ].join("");
    },
    anchors: { gps: [300, 112], dashcam: [344, 62], ai: [322, 74], weight: [320, 229], pwas: [300, 32] },
  };

  // ---------------------------------------------------------------- CRANE (mobile, 50 t)
  K.crane = {
    label: "Mobile crane",
    extent: [46, 680],
    svg: function () {
      return [
        p("M50 170 H600 V200 H50 Z", "bl solid"),                                   // carrier
        p("M78 198 h44 v8 h-44 Z M500 198 h44 v8 h-44 Z", "dl"),                    // outrigger boxes
        p("M600 206 V128 Q600 120 608 120 H650 Q664 120 668 134 L678 176 V206 Z", "bl solid"), // carrier cab
        p("M612 130 H648 L662 166 H612 Z", "dl glass"),
        p("M600 186 H680", "dl"),
        p("M120 170 V128 H300 V170 Z", "bl solid"),                                 // superstructure house
        p("M136 140 h40 M136 150 h40 M136 160 h40", "dl"),
        p("M300 170 V112 Q300 104 308 104 H340 L354 132 V170 Z", "bl solid"),       // operator cab
        p("M308 112 H338 L348 134 H308 Z", "dl glass"),
        p("M138 132 L662 92 L662 76 L138 108 Z", "bl solid"),                       // telescopic boom
        p("M300 120 L300 96 M450 108 L450 86 M570 98 L570 80", "dl"),
        p("M258 168 L322 116", "bl"),                                               // luffing cylinder
        p("M664 92 V122 M656 122 h16 v14 h-16 Z", "dl"),                            // hook stowed
        wheel(110, 228, 32), wheel(184, 228, 32), wheel(468, 228, 32), wheel(542, 228, 32),
      ].join("");
    },
    anchors: { gps: [636, 176], dashcam: [654, 132], ai: [628, 140], weight: [147, 210], pwas: [326, 104] },
  };

  // ---------------------------------------------------------------- TRAILER (low bed)
  K.trailer = {
    label: "Low bed trailer",
    extent: [14, 676],
    svg: function () {
      var ticks = "";
      for (var x = 70; x < 460; x += 30) ticks += "M" + x + " 198 v14 ";
      return [
        p("M44 196 H468 L512 146 H676 V172 H530 L488 214 H44 Z", "bl solid"),      // deck + gooseneck
        p(ticks, "dl"),
        p("M676 146 V172 M630 172 v10", "dl"),                                      // king pin
        p("M560 172 V246 M572 172 V246 M552 246 h28", "bl"),                        // landing legs
        p("M44 200 L16 248 H32 L44 222", "dl"),                                     // rear ramp
        p("M60 214 Q60 204 70 204 H236 Q246 204 246 214", "dl"),
        wheel(90, 236, 26), wheel(150, 236, 26), wheel(210, 236, 26),
      ].join("");
    },
    anchors: { gps: [640, 158], dashcam: [604, 158], ai: [580, 158], weight: [150, 214], pwas: [360, 196] },
  };

  // ---------------------------------------------------------------- yard glyphs (32 x 16, ground y = 16)
  var MINI = {
    truck: '<path d="M20 4 L21.6 1 H27 L27.6 4 L30 8.5 V12 H20 Z"/><path d="M1 10 H21 V12.2 H1 Z"/><path d="M5 9 h7 v1 h-7 Z"/>',
    pickup: '<path d="M1 7 H13.5 L15 3 H22 L25 7 L30 8 V12.4 H1 Z"/>',
    suv: '<path d="M2.2 3 H21 L25 7 L30 8 V12.4 H1 V4.4 Q1 3 2.2 3 Z"/>',
    bus: '<path d="M1 2 H28 Q30 2 30 4 V12.4 H1 Z"/><path class="cut" d="M3 4 H27 V7 H3 Z"/>',
    tanker: '<path d="M3.4 4 H17.6 Q20 4 20 7.4 Q20 10.8 17.6 10.8 H3.4 Q1 10.8 1 7.4 Q1 4 3.4 4 Z"/><path d="M21 2 H28 Q30 2 30 4 V12.4 H21 Z"/><path d="M1 10.5 H21 V12.4 H1 Z"/>',
    heavy: '<path d="M5 11 H25 Q28 11 28 13.5 Q28 16 25 16 H5 Q2 16 2 13.5 Q2 11 5 11 Z"/><path d="M9 11 V6 H13 V1.5 H20 V6 H26 V11 Z"/><path class="ln" d="M10 10 L4 0.5 M4 0.5 V7"/>',
    crane: '<path d="M1 8.6 H26 V12.4 H1 Z"/><path d="M26 5.6 H29 L31 9 V12.4 H26 Z"/><path d="M4 8.6 V5.6 H11 V8.6 Z"/><path d="M4 6.2 L29.5 3 V4.8 L4 8 Z"/>',
    trailer: '<path d="M1 9 H20 L22.4 6 H31 V7.8 H23.2 L21 11 H1 Z"/><path class="ln" d="M26 7.8 V14.6"/>',
  };
  var MINI_WHEELS = {
    truck: [[5, 13.6, 2.4], [10, 13.6, 2.4], [25.5, 13.6, 2.4]],
    pickup: [[7, 13.6, 2.4], [25, 13.6, 2.4]],
    suv: [[7, 13.6, 2.4], [24.5, 13.6, 2.4]],
    bus: [[6, 13.6, 2.4], [25, 13.6, 2.4]],
    tanker: [[5, 13.8, 2.2], [9.6, 13.8, 2.2], [26, 13.8, 2.2]],
    heavy: [],
    crane: [[4, 14, 1.9], [8.2, 14, 1.9], [19, 14, 1.9], [23.2, 14, 1.9]],
    trailer: [[3.2, 13.8, 1.9], [7, 13.8, 1.9], [10.8, 13.8, 1.9]],
  };
  function mini(kind) {
    var s = MINI[kind] || MINI.truck;
    (MINI_WHEELS[kind] || []).forEach(function (w) { s += '<circle cx="' + w[0] + '" cy="' + w[1] + '" r="' + w[2] + '"/>'; });
    return s;
  }

  // ---------------------------------------------------------------- equipment glyphs (vehicle coordinates)
  var EQ = {
    gps: '<rect x="-10" y="-6.5" width="20" height="13" rx="2"/><path d="M5 -6.5 V-13"/><circle cx="5" cy="-14.5" r="1.8"/><path class="eq-dl" d="M-6 -1.5 h7 M-6 2 h5"/>',
    dashcam: '<path d="M-2 -6 L-6 -12 H4"/><rect x="-9" y="-6" width="18" height="11" rx="2"/><circle cx="3" cy="-0.5" r="3.2"/>',
    ai: '<rect x="-7" y="-7" width="14" height="14" rx="3.5"/><circle r="3.6"/><circle class="eq-dot" r="1.1"/>',
    weight: '<rect x="-11" y="-4.5" width="22" height="9" rx="1"/><path class="eq-dl" d="M-6 -4.5 v9 M6 -4.5 v9 M-3 0 h6"/>',
    pwas: '<path d="M-8 4.5 H8 V1 A8 8 0 0 0 -8 1 Z"/><path class="eq-arc" d="M-12 -5 A15 15 0 0 1 12 -5 M-16 -10 A21 21 0 0 1 16 -10"/>',
  };
  function eq(type, x, y, state, extra) {
    return '<g class="eq eq-' + type + " " + (state || "on") + (extra ? " " + extra : "") + '" data-eq="' + type + '" transform="translate(' + x + " " + y + ')">' + EQ[type] + "</g>";
  }

  g.BQ_DRAW = { kinds: K, GROUND: GROUND, mini: mini, eq: eq, W: 720, H: 280 };
})(window);
