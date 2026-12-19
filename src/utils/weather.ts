export type WeatherIconKind =
  | 'sun'
  | 'moon'
  | 'cloud-sun'
  | 'cloud-moon'
  | 'cloud'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'storm';

export function describeWeatherCode(
  code: number,
  isDay: boolean,
): { label: string; icon: WeatherIconKind } {
  if (code === 0) {
    return { label: 'Clear', icon: isDay ? 'sun' : 'moon' };
  }
  if (code === 1) {
    return { label: 'Mostly Clear', icon: isDay ? 'sun' : 'moon' };
  }
  if (code === 2) {
    return { label: 'Partly Cloudy', icon: isDay ? 'cloud-sun' : 'cloud-moon' };
  }
  if (code === 3) {
    return { label: 'Overcast', icon: 'cloud' };
  }
  if (code === 45 || code === 48) {
    return { label: 'Foggy', icon: 'fog' };
  }
  if (code >= 51 && code <= 57) {
    return { label: 'Drizzle', icon: 'drizzle' };
  }
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
    return { label: 'Rain', icon: 'rain' };
  }
  if ((code >= 71 && code <= 77) || (code === 85 || code === 86)) {
    return { label: 'Snow', icon: 'snow' };
  }
  if (code >= 95) {
    return { label: 'Thunderstorm', icon: 'storm' };
  }
  return { label: 'Cloudy', icon: 'cloud' };
}
