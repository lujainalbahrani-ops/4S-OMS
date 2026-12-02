/* Minimal QR code generator (byte mode, error correction level M, versions 1-10),
   used to show the technician link as a QR code. Runs in the browser only: the link is
   never sent anywhere to be encoded. Structure follows the public QR Code specification
   (ISO/IEC 18004): Reed-Solomon error correction, function patterns, zig-zag data
   placement and the 8 masks (the mask with the lowest penalty is used).

   ItsQr.svg(text, { size }) -> <svg> element (dark modules drawn as one path). */
(function (global, document) {
  "use strict";

  // Error correction level M, versions 1..10.
  var EC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  var NUM_BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
  var FORMAT_BITS_M = 0; // M = 00

  function rawDataModules(ver) {
    var result = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      var numAlign = Math.floor(ver / 7) + 2;
      result -= (25 * numAlign - 10) * numAlign - 55;
      if (ver >= 7) result -= 36;
    }
    return result;
  }
  function dataCodewords(ver) {
    return Math.floor(rawDataModules(ver) / 8) - EC_PER_BLOCK[ver] * NUM_BLOCKS[ver];
  }

  // ---- Reed-Solomon over GF(2^8) with polynomial 0x11D
  function gfMul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xff;
  }
  function rsDivisor(degree) {
    var result = [];
    for (var i = 0; i < degree - 1; i++) result.push(0);
    result.push(1);
    var root = 1;
    for (var j = 0; j < degree; j++) {
      for (var k = 0; k < result.length; k++) {
        result[k] = gfMul(result[k], root);
        if (k + 1 < result.length) result[k] ^= result[k + 1];
      }
      root = gfMul(root, 0x02);
    }
    return result;
  }
  function rsRemainder(data, divisor) {
    var result = divisor.map(function () { return 0; });
    data.forEach(function (b) {
      var factor = b ^ result.shift();
      result.push(0);
      divisor.forEach(function (coef, i) { result[i] ^= gfMul(coef, factor); });
    });
    return result;
  }

  function utf8Bytes(text) {
    var out = [];
    var enc = unescape(encodeURIComponent(text));
    for (var i = 0; i < enc.length; i++) out.push(enc.charCodeAt(i));
    return out;
  }

  function encode(text) {
    var data = utf8Bytes(text);
    var ver = 1;
    for (; ver <= 10; ver++) {
      var bitsNeeded = 4 + (ver < 10 ? 8 : 16) + data.length * 8;
      if (bitsNeeded <= dataCodewords(ver) * 8) break;
    }
    if (ver > 10) throw new Error("Text too long for this QR generator");

    // Bit stream: mode 0100 (byte), length, data, terminator and padding.
    var bits = [];
    var push = function (val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    push(4, 4);
    push(data.length, ver < 10 ? 8 : 16);
    data.forEach(function (b) { push(b, 8); });
    var capacity = dataCodewords(ver) * 8;
    push(0, Math.min(4, capacity - bits.length));
    push(0, (8 - (bits.length % 8)) % 8);
    for (var pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) push(pad, 8);
    var codewords = [];
    for (var b = 0; b < bits.length; b += 8) {
      var v = 0;
      for (var k = 0; k < 8; k++) v = (v << 1) | bits[b + k];
      codewords.push(v);
    }

    // Split into blocks, add error correction, interleave.
    var numBlocks = NUM_BLOCKS[ver];
    var ecLen = EC_PER_BLOCK[ver];
    var rawCodewords = Math.floor(rawDataModules(ver) / 8);
    var numShort = numBlocks - (rawCodewords % numBlocks);
    var shortLen = Math.floor(rawCodewords / numBlocks);
    var divisor = rsDivisor(ecLen);
    var blocks = [];
    for (var i = 0, off = 0; i < numBlocks; i++) {
      var dat = codewords.slice(off, off + shortLen - ecLen + (i < numShort ? 0 : 1));
      off += dat.length;
      var ecc = rsRemainder(dat, divisor);
      if (i < numShort) dat.push(0); // placeholder so all blocks have equal length
      blocks.push(dat.concat(ecc));
    }
    var all = [];
    for (var col = 0; col < blocks[0].length; col++) {
      blocks.forEach(function (blk, bi) {
        if (col !== shortLen - ecLen || bi >= numShort) all.push(blk[col]);
      });
    }
    return { ver: ver, codewords: all };
  }

  function alignmentPositions(ver) {
    if (ver === 1) return [];
    var numAlign = Math.floor(ver / 7) + 2;
    var step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (numAlign * 2 - 2)) * 2;
    var result = [6];
    for (var pos = ver * 4 + 10; result.length < numAlign; pos -= step) result.splice(1, 0, pos);
    return result;
  }

  function build(text) {
    var enc = encode(text);
    var ver = enc.ver;
    var size = ver * 4 + 17;
    var mods = [];
    var isFn = [];
    for (var y = 0; y < size; y++) { mods.push(new Array(size).fill(false)); isFn.push(new Array(size).fill(false)); }
    var setFn = function (x, y, dark) { mods[y][x] = dark; isFn[y][x] = true; };

    // Timing patterns
    for (var i = 0; i < size; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
    // Finder patterns with separators
    [[3, 3], [size - 4, 3], [3, size - 4]].forEach(function (c) {
      for (var dy = -4; dy <= 4; dy++) {
        for (var dx = -4; dx <= 4; dx++) {
          var dist = Math.max(Math.abs(dx), Math.abs(dy));
          var xx = c[0] + dx, yy = c[1] + dy;
          if (xx >= 0 && xx < size && yy >= 0 && yy < size) setFn(xx, yy, dist !== 2 && dist !== 4);
        }
      }
    });
    // Alignment patterns
    var al = alignmentPositions(ver);
    al.forEach(function (ay, ai) {
      al.forEach(function (ax, aj) {
        if ((ai === 0 && aj === 0) || (ai === 0 && aj === al.length - 1) || (ai === al.length - 1 && aj === 0)) return;
        for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) setFn(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      });
    });
    // Reserve format areas (real bits drawn after masking) and the dark module.
    var drawFormat = function (mask) {
      var dataBits = (FORMAT_BITS_M << 3) | mask;
      var rem = dataBits;
      for (var r = 0; r < 10; r++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var bitsF = ((dataBits << 10) | rem) ^ 0x5412;
      var bit = function (n) { return ((bitsF >>> n) & 1) !== 0; };
      for (var a = 0; a <= 5; a++) setFn(8, a, bit(a));
      setFn(8, 7, bit(6)); setFn(8, 8, bit(7)); setFn(7, 8, bit(8));
      for (var b2 = 9; b2 < 15; b2++) setFn(14 - b2, 8, bit(b2));
      for (var c2 = 0; c2 < 8; c2++) setFn(size - 1 - c2, 8, bit(c2));
      for (var d2 = 8; d2 < 15; d2++) setFn(8, size - 15 + d2, bit(d2));
      setFn(8, size - 8, true);
    };
    drawFormat(0);
    // Version information (versions 7+)
    if (ver >= 7) {
      var remV = ver;
      for (var r2 = 0; r2 < 12; r2++) remV = (remV << 1) ^ ((remV >>> 11) * 0x1f25);
      var vbits = (ver << 12) | remV;
      for (var n = 0; n < 18; n++) {
        var vb = ((vbits >>> n) & 1) !== 0;
        var aa = size - 11 + (n % 3), bb = Math.floor(n / 3);
        setFn(aa, bb, vb); setFn(bb, aa, vb);
      }
    }

    // Data placement (zig-zag from the bottom right, skipping the timing column).
    var bitIndex = 0;
    var totalBits = enc.codewords.length * 8;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = right - j;
          var upward = ((right + 1) & 2) === 0;
          var yy2 = upward ? size - 1 - vert : vert;
          if (!isFn[yy2][x] && bitIndex < totalBits) {
            mods[yy2][x] = ((enc.codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0;
            bitIndex++;
          }
        }
      }
    }

    var MASKS = [
      function (x, y) { return (x + y) % 2 === 0; },
      function (x, y) { return y % 2 === 0; },
      function (x) { return x % 3 === 0; },
      function (x, y) { return (x + y) % 3 === 0; },
      function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; },
      function (x, y) { return ((x * y) % 2) + ((x * y) % 3) === 0; },
      function (x, y) { return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; },
      function (x, y) { return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; },
    ];
    var applyMask = function (m) {
      for (var yy = 0; yy < size; yy++) for (var xx = 0; xx < size; xx++) if (!isFn[yy][xx] && MASKS[m](xx, yy)) mods[yy][xx] = !mods[yy][xx];
    };
    // Penalty (rules 1, 2 and 4 of the specification) to choose the mask.
    var penalty = function () {
      var p = 0, dark = 0;
      for (var yy = 0; yy < size; yy++) {
        for (var dir = 0; dir < 2; dir++) {
          var run = 1;
          for (var xx = 1; xx < size; xx++) {
            var a1 = dir ? mods[xx][yy] : mods[yy][xx];
            var a0 = dir ? mods[xx - 1][yy] : mods[yy][xx - 1];
            if (a1 === a0) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1;
          }
        }
      }
      for (var y3 = 0; y3 < size - 1; y3++) for (var x3 = 0; x3 < size - 1; x3++) {
        var c = mods[y3][x3];
        if (c === mods[y3][x3 + 1] && c === mods[y3 + 1][x3] && c === mods[y3 + 1][x3 + 1]) p += 3;
      }
      mods.forEach(function (row) { row.forEach(function (m) { if (m) dark++; }); });
      var total = size * size;
      p += Math.ceil(Math.abs(dark * 20 - total * 10) / total - 1) * 10;
      return p;
    };
    var best = 0, bestP = Infinity;
    for (var m = 0; m < 8; m++) {
      applyMask(m); drawFormat(m);
      var pen = penalty();
      if (pen < bestP) { bestP = pen; best = m; }
      applyMask(m); // undo
    }
    applyMask(best);
    drawFormat(best);
    return { size: size, modules: mods };
  }

  function svg(text, opts) {
    var q = build(text);
    var border = 4;
    var dim = q.size + border * 2;
    var d = [];
    q.modules.forEach(function (row, y) { row.forEach(function (on, x) { if (on) d.push("M" + (x + border) + " " + (y + border) + "h1v1h-1z"); }); });
    var NS = "http://www.w3.org/2000/svg";
    var s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", "0 0 " + dim + " " + dim);
    s.setAttribute("width", String((opts && opts.size) || 220));
    s.setAttribute("height", String((opts && opts.size) || 220));
    s.setAttribute("role", "img");
    s.setAttribute("shape-rendering", "crispEdges");
    var bg = document.createElementNS(NS, "rect");
    bg.setAttribute("width", "100%"); bg.setAttribute("height", "100%"); bg.setAttribute("fill", "#ffffff");
    var p = document.createElementNS(NS, "path");
    p.setAttribute("d", d.join("")); p.setAttribute("fill", "#000000");
    s.appendChild(bg); s.appendChild(p);
    return s;
  }

  global.ItsQr = { svg: svg, build: build };
})(window, document);
