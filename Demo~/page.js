// Ties the panel to the stage and shows the C# line that does the same in Unity.
import { createStage, DEFAULTS } from './stage.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const header = $('stage');

// Name in Unity's Inspector, where it lives in C#, smallest, largest, step.
const FIELDS = {
  windX: ['Wind X', 'wind', -3, 3, 0.1],
  height: ['Height', 'detail.height', 0.15, 3, 0.05],
  flames: ['Flames', 'detail.flames', 0, 2, 0.05],
  smoke: ['Smoke', 'detail.smoke', 0, 2, 0.05],
  sparks: ['Sparks', 'detail.sparks', 0, 2, 0.05],
  bloom: ['Bloom', 'detail.bloom', 0, 2, 0.05],
  charring: ['Charring', 'detail.charring', 0, 2, 0.05],
  turbulence: ['Turbulence', 'detail.turbulence', 0, 2, 0.05],
  light: ['Light', 'detail.light', 0, 2, 0.05],
  sound: ['Sound', 'detail.sound', 0, 1, 0.05],
  spreadSeconds: ['Spread Seconds', 'spreadSeconds', 0.5, 12, 0.1],
  quenchSeconds: ['Quench Seconds', 'quenchSeconds', 0, 4, 0.1],
};
const neat = (n) => String(Math.round(n * 100) / 100);
const float = (n) => `${neat(n)}f`;
const say = (line) => { $('line').textContent = line; };
const fill = (range) => {
  range.style.setProperty('--at', `${((range.value - range.min) / (range.max - range.min)) * 100}%`);
  const out = range.parentElement.querySelector('output');
  if (out) out.textContent = neat(+range.value);
};

let touched = false;
const stage = createStage(header, {
  onIgnite(_, byHand) {
    if (byHand) {
      touched = true;
      $('hint').hidden = true;
    }
    say(byHand ? 'fire.TryIgnite(hit.point, 0.3f, null);' : 'fire.TryIgnite(torch.position, 0.3f, null);');
  },
  onFrame(s) {
    header.classList.add('ready');
    // The slider follows a fire that spreads by itself, as it does in Unity.
    if (document.activeElement === $('burn') && $('burn').matches(':active')) return;
    const at = Math.round(s.burn * 100) / 100;
    if (+$('burn').value !== at) {
      $('burn').value = at;
      fill($('burn'));
    }
  },
});

if (stage) {
  for (const id of ['panel', 'code', 'sound', 'hint']) $(id).hidden = false;
  window.stage = stage;

  const room = () => {
    const wide = innerWidth > 860, side = wide ? 328 + Math.min(52, innerWidth * 0.04) : 0;
    stage.shift = side / innerWidth;
  };
  addEventListener('resize', room);
  room();

  $('burn').addEventListener('input', (e) => {
    stage.burn = +e.target.value;
    fill(e.target);
    say(`fire.Burn = ${float(+e.target.value)};`);
  });
  $('light').addEventListener('click', () => {
    if (!stage.ignite()) { stage.reset(); stage.ignite(); }
  });
  $('quench').addEventListener('click', () => { stage.extinguish(); say('fire.Extinguish();'); });
  $('reset').addEventListener('click', () => { stage.reset(); say('fire.ResetFire();'); });
  const tell = (what) => {
    $('told').hidden = !what;
    for (const one of $('told').children) one.hidden = one.dataset.told !== what;
  };
  const choose = (prop) => { document.querySelector(`input[value=${prop}]`).checked = true; };
  stage.ready.then(() => choose(stage.prop));
  // The last choice opens a file. Clicking it again picks another one.
  const own = document.querySelector('input[value=own]');
  own.addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', async () => {
    const [file] = $('file').files;
    $('file').value = '';
    if (!file) return;
    tell('busy');
    try {
      await stage.open(file);
      say('gameObject.AddComponent<DynamicFire>();');
      tell('here');
    } catch {
      tell('bad');
      choose(stage.prop);
    }
  });
  $('props').addEventListener('change', (e) => {
    if (e.target === own) return;
    tell('');
    const next = e.target.value;
    say('gameObject.AddComponent<DynamicFire>();');
    stage.show(next).then(() => {
      if (stage.prop === next) setTimeout(() => stage.ignite(), calm ? 0 : 500);
    }, () => choose(stage.prop));
  });

  $('fields').innerHTML = Object.entries(FIELDS).map(([key, [label, , min, max, step]]) =>
    `<label class="row">${label}<input type="range" id="${key}" min="${min}" max="${max}" step="${step}" value="${DEFAULTS[key]}"><output></output></label>`).join('');
  $('fields').addEventListener('input', ({ target }) => {
    const value = +target.value;
    stage.set(target.id, value);
    fill(target);
    say(target.id === 'windX' ? `fire.wind = new Vector3(${float(value)}, 0f, 0f);` : `fire.${FIELDS[target.id][1]} = ${float(value)};`);
  });
  $('quality').value = stage.quality;
  $('quality').addEventListener('change', (e) => {
    const on = stage.burning;
    stage.quality = e.target.value;
    if (on) stage.ignite();
    say(`fire.quality = DynamicFire.Detail.${e.target.selectedOptions[0].text};`);
  });
  $('defaults').addEventListener('click', () => {
    for (const key of Object.keys(FIELDS)) {
      $(key).value = DEFAULTS[key];
      fill($(key));
      stage.set(key, DEFAULTS[key]);
    }
  });
  document.querySelectorAll('.panel input[type=range]').forEach(fill);
  $('panel').addEventListener('submit', (e) => e.preventDefault());
  $('sound').addEventListener('click', (e) => {
    const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
    e.currentTarget.setAttribute('aria-pressed', on);
    stage.listen(on);
  });

  say('fire.TryIgnite(hit.point, 0.3f, null);');
  // The first fire lights itself, unless the visitor was quicker or asked for less motion.
  if (!calm) stage.ready.then(() => setTimeout(() => { if (!touched && !stage.burning) stage.ignite(); }, 900));
} else {
  $('missing').hidden = false;
}

$('language').addEventListener('click', () => {
  const next = document.documentElement.dataset.show === 'ko' ? 'en' : 'ko';
  document.documentElement.dataset.show = document.documentElement.lang = next;
  try { localStorage.setItem('language', next); } catch {}
});
document.documentElement.lang = document.documentElement.dataset.show;

document.addEventListener('click', async (e) => {
  const button = e.target.closest('[data-copy]');
  if (!button) return;
  const source = $(button.dataset.copy);
  const korean = document.documentElement.dataset.show === 'ko';
  let done = true;
  try {
    await navigator.clipboard.writeText(source.textContent);
  } catch {
    // No clipboard here. Select the text, so that one key press copies it.
    getSelection().selectAllChildren(source);
    done = false;
  }
  const was = button.innerHTML;
  if (button.dataset.busy) return;
  button.dataset.busy = 1;
  button.textContent = done ? (korean ? '복사됨' : 'Copied') : (korean ? '선택됨' : 'Selected');
  setTimeout(() => { button.innerHTML = was; delete button.dataset.busy; }, 1400);
});
