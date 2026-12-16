/**
 * Live client-side endpoints copied from the Squarespace Dispatch blocks.
 * Sheet ids are link-shared Viewer spreadsheets. Form URLs and entry ids are
 * the public Google Form fields those blocks already post from the browser.
 * No secrets belong here. Step 2 can wrap these reads in a Pages Function
 * by changing `fetchSheetCsv` in src/lib/gviz.ts.
 */

export const SHEETS = {
  /** BRDZ Morning Count Data — tabs DII4, DII5 */
  morningCount: '1u7jm6jvJVzrJ0OXtwfs_8VP1Jzf1oxEZxWuoQSIw6zs',
  /** BRDZ DVIC Data — Status, Rows_DII4, Rows_DII5, RequestStatus */
  dvic: '1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M',
  /** BRDZ DVIC Requests — tab Requests */
  dvicRequests: '1eCsweIOr1DQ4N7H4viXBizJ_i1W_EcUIZvo65WKaFOs',
  /** BRDZ EDV Data — tabs DII4, DII5 */
  edv: '1OWj66o14FNO5c2Gy5Gjiq-GyNlM1ZMpIK7kfK5qrDSw',
  /** BRDZ Late RTS Data — Snapshots, RequestStatus */
  lateRts: '1mLOjFrAzW19Fn3BMbPJbBRRD7mHMjzBxPDJ8fH2e1Kg',
  /** BRDZ Late RTS Requests — Form responses */
  lateRtsRequests: '1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk',
  /** BRDZ Van Affinity Data — Fleet, VanHistory, Status */
  vanAffinity: '1coKGK4AaPw1bfrBSIVO-Hx00vprQgTkf2UUxtnS3Xl0',
  /** BRDZ Pace Check Data — tab PaceCheck */
  paceCheck: '1vL_RuEbMppLA07juO8ztXLbyMNjpzBHIYekg3dDneQo',
} as const

/** Client keys come from .env at build time (see .env.example). They still ship in the built page, so the Apps Script stays the authority. */
export const SCRIPT = {
  offerShared: {
    url: 'https://script.google.com/macros/s/AKfycbwhiI5eiWZX-s4OK5Z-eCfRWrw5UmgEoWnWgomTFCNug-XkLQ0A_AlMBiLGwa98ts2B/exec',
    key: import.meta.env.VITE_OFFER_SHARED_KEY ?? '',
  },
  robot: {
    url: 'https://script.google.com/macros/s/AKfycbwvtykONXQb6rhHOQiEoTokniKDVl1o2RYVh_r53eMC-XjnaORtNp9NlieV-CGF1j9G/exec',
    key: import.meta.env.VITE_ROBOT_KEY ?? '',
  },
  hr: 'https://script.google.com/macros/s/AKfycbzjoLNOBGM5tiRp1xvzSoYh4blPQwnDGWFsE68QMEoVQ_RdlQUuPnamwOA0trKDLoxwxQ/exec',
  onboarding: 'https://script.google.com/macros/s/AKfycbwj_Z2jKDZFZsJjVv86KKS-FjA49gho5bDY9xSJsarwKOta1GHIuo_w3dzlHZsQp__dvg/exec',
  vehicleFlagsKey: import.meta.env.VITE_VEHICLE_FLAGS_DASH_KEY ?? '',
  paveKey: import.meta.env.VITE_PAVE_DASH_KEY ?? '',
  smartRecruiters: 'https://www.smartrecruiters.com/app/jobs/all',
  indeed: 'https://employers.indeed.com/home',
} as const

export const FORMS = {
  dvic: {
    url: 'https://docs.google.com/forms/d/e/1FAIpQLSerG43-eEKnZXdHNTJPKewS-Yiy4QJXqQGxf77JXBh5H9FmxA/formResponse',
    signature: 'BRDZ Robot',
    entry: {
      request_id: '1915854750',
      type: '1063646274',
      station: '237159695',
      driver_name: '694994007',
      route_code: '1042211260',
      reason: '1118394979',
      message: '1208777681',
      requested_by: '564516367',
      client_epoch: '1646730673',
    },
  },
  lateRts: {
    url: 'https://docs.google.com/forms/d/e/1FAIpQLSeIeeHbMcmjc2lhjxXbq2MyFAUyp0jqce4I_hfysEZomhgomQ/formResponse',
    entry: {
      request_id: '1354800079',
      type: '1652042874',
      station: '491494939',
      route_code: '899486395',
      status: '92776573',
      rescuer: '642649876',
      mode: '979747064',
      requested_by: '1068644355',
      client_epoch: '693955874',
    },
  },
} as const

export const MAP_TILES = {
  edv: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  lateRts: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '&copy; OpenStreetMap contributors',
} as const

export function gvizCsvUrl(sheetId: string, tab: string, cacheBust = Date.now()): string {
  return `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(tab)}&_=${cacheBust}`
}
