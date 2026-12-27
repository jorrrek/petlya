// Catch failures before the title screen is ready, including top-level asset loads.
import('./main.js').catch((error) => {
  console.error('Петля: ошибка запуска', error);
  const panel = document.querySelector('.startup-error');
  if (error?.name === 'RendererError') {
    panel.querySelector('h2').textContent = 'Не удалось запустить 3D-графику';
    panel.querySelector('p').textContent = 'Для игры нужен WebGL 2. Открой ссылку в обычном браузере на устройстве. Проверь, включено ли аппаратное ускорение, и перезапусти браузер.';
  }
  document.getElementById('ui').inert = true;
  const retry = panel.querySelector('button');
  retry.onclick = () => location.reload();
  panel.hidden = false;
  retry.focus();
});
