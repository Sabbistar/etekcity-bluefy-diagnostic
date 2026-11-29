'use strict';

const ScalePacket = (() => {
  function decode(view) {
    if (!(view instanceof DataView) || view.byteLength !== 16 ||
        view.getUint8(0) !== 0xa5 || view.getUint8(1) !== 0x02) return null;
    const flag = view.getUint8(15);
    return {
      grams: view.getUint16(11, true) / 10,
      stability: flag === 1 ? 'stable' : flag === 0 ? 'unstable' : 'unknown'
    };
  }

  function hex(view) {
    return Array.from(
      new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
      byte => byte.toString(16).padStart(2, '0').toUpperCase()
    ).join(' ');
  }

  return {decode, hex};
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ScalePacket;
