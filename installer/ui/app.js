const $ = (id) => document.getElementById(id)
let cur = 'welcome'
function show (id) { const a = $(cur), b = $(id); a.classList.remove('on'); a.classList.add('gone'); b.classList.remove('gone'); b.classList.add('on'); cur = id }
$('min').onclick = () => setup.minimize()
$('cls').onclick = () => { if (cur !== 'progress') setup.close() }
setup.info().then(i => { $('path').textContent = (i.update ? 'Обновление · ' : '') + i.dir; if (i.update) $('go').textContent = 'Обновить' })

// слайды во время установки
const slides = [...document.querySelectorAll('.slide')]
slides.forEach(() => $('sdots').appendChild(document.createElement('i')))
let si = 0, timer = null
function slide (n) {
  slides[si].classList.remove('on'); slides[si].classList.add('out')
  const prev = slides[si]; setTimeout(() => prev.classList.remove('out'), 800)
  si = n % slides.length; slides[si].classList.add('on')
  ;[...$('sdots').children].forEach((d, i) => d.classList.toggle('on', i === si))
}
$('sdots').children[0].classList.add('on')

let shown = 0, target = 0, real = 0, t0 = 0
const MIN = 11000 // прогресс идёт вместе со слайдами, даже если распаковка быстрее
function paint () { if (t0) target = Math.min(real, Math.max(0.01, (Date.now() - t0) / MIN)); shown += (target - shown) * 0.12; if (target - shown < 0.002) shown = target; $('fill').style.width = (shown * 100).toFixed(1) + '%'; $('ppct').textContent = Math.round(shown * 100) + '%'; requestAnimationFrame(paint) }
requestAnimationFrame(paint)
setup.onProgress(p => {
  real = Math.max(real, Math.min(p, 0.97))
  $('pstat').textContent = p < 0.03 ? 'Подготовка…' : 'Копирование файлов…'
})

async function run () {
  show('progress'); real = 0.01; t0 = Date.now()
  timer = setInterval(() => slide(si + 1), 3600)
  const started = Date.now()
  const r = await setup.install()
  real = 0.97
  const left = MIN - (Date.now() - started) // дать посмотреть хотя бы пару слайдов
  if (left > 0) await new Promise(res => setTimeout(res, left))
  $('pstat').textContent = 'Создание ярлыков…'
  t0 = 0; real = 1; target = 1
  await new Promise(res => setTimeout(res, 700))
  clearInterval(timer)
  if (r.ok) show('done'); else { $('err').textContent = r.error || 'Неизвестная ошибка'; show('fail') }
}
$('go').onclick = run
$('retry').onclick = run
$('run').onclick = () => setup.launch()
$('later').onclick = () => setup.close()
// тест: ?screen=progress|done
const q = new URLSearchParams(location.search).get('screen')
if (q === 'done') show('done')
