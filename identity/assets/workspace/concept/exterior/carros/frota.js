export const CAR_WIDTH = 58;
export const CAR_HEIGHT = 24;
export const CAR_WHEEL_PHASES = 16;
export const CAR_PHASE_DISTANCE = (2 * Math.PI * 4) / CAR_WHEEL_PHASES;

export const carProfiles = [
  { make: 'Ferrari', model: 'LaFerrari', file: 'ferrari-laferrari-perfil', paint: '#e36658',
    sheet: new URL('./ferrari-laferrari-perfil-rodas.png', import.meta.url).href },
  { make: 'Porsche', model: '911 GT3 RS', file: 'porsche-911-gt3-rs-perfil', paint: '#e8eadc',
    sheet: new URL('./porsche-911-gt3-rs-perfil-rodas.png', import.meta.url).href },
  { make: 'Lamborghini', model: 'SVJ apron', file: 'lamborghini-aventador-svj-perfil', paint: '#b8ab75',
    sheet: new URL('./lamborghini-aventador-svj-perfil-rodas.png', import.meta.url).href },
  { make: 'Citroën', model: 'Saxo', file: 'citroen-saxo-1998', paint: '#e0e3db',
    sheet: new URL('./citroen-saxo-1998-rodas.png', import.meta.url).href },
  { make: 'Peugeot', model: '206 GTI', file: 'peugeot-206-gti', paint: '#c5e0dc',
    sheet: new URL('./peugeot-206-gti-rodas.png', import.meta.url).href },
  { make: 'Toyota', model: 'Supra Mk4', file: 'toyota-supra-mk4', paint: '#e7a24f',
    sheet: new URL('./toyota-supra-mk4-rodas.png', import.meta.url).href },
];

let images;
export function loadCarProfiles() {
  images ??= carProfiles.map(({ sheet }) => {
    const image = new Image();
    image.src = sheet;
    return image;
  });
  return images;
}

export function carWheelPhase(distance) {
  return Math.floor(distance / CAR_PHASE_DISTANCE) % CAR_WHEEL_PHASES;
}

export function paintCar(ctx, image, phase, facing, x, y) {
  if (!image?.complete || !image.naturalWidth) return;
  if (facing === 1) {
    ctx.drawImage(image, phase * CAR_WIDTH, 0, CAR_WIDTH, CAR_HEIGHT, x, y, CAR_WIDTH, CAR_HEIGHT);
    return;
  }
  ctx.save();
  ctx.translate(x + CAR_WIDTH, y);
  ctx.scale(-1, 1);
  ctx.drawImage(image, phase * CAR_WIDTH, 0, CAR_WIDTH, CAR_HEIGHT, 0, 0, CAR_WIDTH, CAR_HEIGHT);
  ctx.restore();
}
