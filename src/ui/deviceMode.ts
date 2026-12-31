export const isDesktop = () => matchMedia('(pointer: fine)').matches && innerWidth >= 800;

export function watchDeviceMode() {
  const apply = () => (document.body.dataset.mode = isDesktop() ? 'desktop' : 'mobile');
  addEventListener('resize', apply);
  apply();
}
