import { saveWeather, WEATHER, WEATHER_IDS, type WeatherId } from '../render/weather';

/** 天氣選單：放在「開始試航」左側，船塢與航行中都能切換 */
export function createWeatherPicker(weather: { readonly id: WeatherId; set(id: WeatherId): Promise<boolean> }) {
  const el = document.createElement('select');
  el.id = 'weather';
  el.setAttribute('aria-label', '天氣');
  for (const id of WEATHER_IDS) el.add(new Option(WEATHER[id].name, id));
  el.value = weather.id;
  el.onchange = async () => {
    el.disabled = true; // 下載天空期間不重複切換
    const ok = await weather.set(el.value as WeatherId);
    el.disabled = false;
    el.value = weather.id; // 載入失敗時回到目前的天氣
    if (ok) saveWeather(weather.id);
    el.blur();             // 讓鍵盤操作回到船上
  };
  document.body.append(el);
}
