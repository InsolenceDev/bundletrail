import { bytes } from './format.js'

// The outer rails encode phase and width. The middle ribbons cross when
// matched input bytes change phase. Remaining changes taper within a phase.
export function distribution(report) {
  const { initial, lazy, total } = report.phases
  const { toInitial: eager, toLazy: deferred } = report.movement
  const scale = 1000 / Math.max(1, total.before, total.after)
  const upper = initial.before - deferred
  const lower = initial.after - eager
  const x = (n) => n * scale
  function band(start, end, width, nextWidth, fill) {
    if (!width && !nextWidth) return ''
    return (
      '<path fill="' +
      fill +
      '" d="M ' +
      x(start) +
      ' 12 C ' +
      x(start) +
      ' 61 ' +
      x(end) +
      ' 59 ' +
      x(end) +
      ' 108 H ' +
      x(end + nextWidth) +
      ' C ' +
      x(end + nextWidth) +
      ' 59 ' +
      x(start + width) +
      ' 61 ' +
      x(start + width) +
      ' 12 Z"/>'
    )
  }
  function rail(y, first, second) {
    return (
      '<rect x="0" y="' +
      y +
      '" width="' +
      x(first) +
      '" height="12" fill="#394ecc"/>' +
      '<rect x="' +
      x(first) +
      '" y="' +
      y +
      '" width="' +
      x(second) +
      '" height="12" fill="#0b7969"/>'
    )
  }
  function key(label, revision) {
    return (
      '<div class="axis"><span>' +
      label +
      '</span><span>' +
      bytes(initial[revision]) +
      '</span><span>' +
      bytes(lazy[revision]) +
      '</span></div>'
    )
  }
  const alt =
    'Base initial ' +
    initial.before +
    ' bytes, lazy ' +
    lazy.before +
    ' bytes. Next initial ' +
    initial.after +
    ' bytes, lazy ' +
    lazy.after +
    ' bytes.'
  // Every interpolated value here is a validated number or a fixed literal.
  return (
    key('Base', 'before') +
    '<svg role="img" aria-label="' +
    alt +
    '" viewBox="0 0 1000 120" preserveAspectRatio="none">' +
    '<defs><linearGradient id="earlier" x2="0%" y2="100%"><stop stop-color="#35ad98"/><stop offset="1" stop-color="#5666dd"/></linearGradient><linearGradient id="later" x2="0%" y2="100%"><stop stop-color="#5666dd"/><stop offset="1" stop-color="#35ad98"/></linearGradient></defs>' +
    band(0, eager, upper, lower, '#cdd5ff') +
    band(
      initial.before + eager,
      initial.after,
      lazy.before - eager,
      lazy.after - deferred,
      '#b7e7dc',
    ) +
    band(upper, total.after - deferred, deferred, deferred, 'url(#later)') +
    band(initial.before, 0, eager, eager, 'url(#earlier)') +
    rail(0, initial.before, lazy.before) +
    rail(108, initial.after, lazy.after) +
    '</svg>' +
    key('Next', 'after')
  )
}
