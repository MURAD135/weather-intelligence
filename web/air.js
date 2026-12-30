import {check,place} from './domain.js'
import {transport} from './network.js'
import {columnNames,series,matchGrid,checkTime,currentInterval} from './open-meteo.js'

// A single explicit grid makes the attribution and spatial resolution reproducible.
// US AQI is supplied by the provider, never back-calculated from instantaneous PM.
const mass = ['μg/m³',0,1000000]
const fields = {
  aqi:['us_aqi','USAQI',0,100000],
  pm25:['pm2_5',...mass], pm10:['pm10',...mass], dust:['dust',...mass],
  o3:['ozone',...mass], co:['carbon_monoxide',...mass],
  no2:['nitrogen_dioxide',...mass], so2:['sulphur_dioxide',...mass]
}
export function airLevel(aqi,ar=true) {
  if (!Number.isFinite(aqi) || aqi < 0) return ar?'غير متاح':'Unavailable'
  const band = [50,100,150,200,300,Infinity].findIndex(max=>aqi<=max)
  return (ar
    ? ['جيد','معتدل','غير صحي للفئات الحساسة','غير صحي','غير صحي جدًا','خطِر']
    : ['Good','Moderate','Unhealthy for sensitive groups','Unhealthy','Very unhealthy','Hazardous'])[band]
}
export function decodeAir(raw,location,retrieved) {
  location = place(location)
  matchGrid(raw,location,'GMT')
  const [current] = series(raw,'current',fields)
  current.interval=currentInterval(raw)
  const hours = series(raw,'hourly',fields)
  checkTime(current,hours,retrieved)
  check([current,...hours].some(r=>Object.keys(fields).some(k=>Number.isFinite(r[k]))))
  return {
    provider:'Open-Meteo', model:'CAMS Global', resolution:'0.4° (~45 km)',
    kind:'model-derived', standard:'US AQI', attribution:'CAMS ENSEMBLE · CAMS Global · Open-Meteo',
    grid:[raw.latitude,raw.longitude], location, retrieved, current, hours,
    elevation:raw.elevation??null, run:null, uncertainty:null
  }
}
export function airProvider(get = transport()) {
  return {
    id:'cams-global-v1', decode:decodeAir,
    forecast(city,signal) {
      const {lat,lon} = place(city)
      const params = new URLSearchParams({
        latitude:lat,longitude:lon,domains:'cams_global',timezone:'GMT',timeformat:'unixtime',
        current:columnNames(fields),hourly:columnNames(fields),forecast_hours:73
      })
      return get('https://air-quality-api.open-meteo.com/v1/air-quality?'+params,signal)
    }
  }
}
