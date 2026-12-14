const comparison = document.querySelector('.fan-comparison-stage');
const slider = comparison.querySelector('input');

function showComparison() {
  comparison.style.setProperty('--split', `${slider.value}%`);
}

slider.addEventListener('input', showComparison);
showComparison();
