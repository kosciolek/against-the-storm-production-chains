// It never stops raining in this game.

export function startRain(canvas) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ctx = canvas.getContext('2d');
  let drops = [];
  const resize = () => {
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    drops = Array.from({ length: Math.round((innerWidth * innerHeight) / 11000) }, () => ({ x: Math.random() * innerWidth * 1.2, y: Math.random() * innerHeight, z: 0.35 + Math.random() * 0.65 }));
  };
  addEventListener('resize', resize);
  resize();
  let last = 0;
  const frame = (now) => {
    requestAnimationFrame(frame); // paused by the browser while the tab is hidden
    if (now - last < 32) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineWidth = 1;
    for (const d of drops) {
      d.y += 950 * d.z * dt;
      d.x -= 190 * d.z * dt;
      if (d.y > canvas.height) { d.y = -30; d.x = Math.random() * canvas.width * 1.2; }
      ctx.strokeStyle = `rgba(170, 205, 230, ${0.17 * d.z})`;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - 5 * d.z, d.y + 25 * d.z);
      ctx.stroke();
    }
  };
  requestAnimationFrame(frame);
}
