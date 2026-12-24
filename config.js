// config.js - saari keys aur constants ek jagah.
// IMPORTANT: yahan sirf PUBLIC keys daalein. service_role key kabhi mat daalein.

export const CONFIG = {
  // ---- Supabase ----
  SUPABASE_URL: 'https://ywuonhlgdhkwbygkpoza.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_GNfarciMzhkuaSFcTf5wtA_JoRtxsbA',

  // ---- EmailJS ----
  EMAILJS_PUBLIC_KEY: 'GIbeIviQo1ehc1gxX',
  EMAILJS_SERVICE_ID: 'service_4jkbsfo',
  EMAILJS_TEMPLATES: {
    orderToAdmin: 'template_ihpt477',
    orderToClient: 'template_ihpt477',
    contactToAdmin: 'template_ihpt477',
    demoReady: 'template_ihpt477',
    reviewToAdmin: 'template_ihpt477',
  },

  // ---- Business ----
  BRAND: 'PixelForge',
  WHATSAPP: '919263602455',          // country code ke saath, + ya space nahi
  EMAIL: 'sahilfact549@gmail.com',
  HOURS: 'Mon–Sat, 10am – 9pm IST',

  // ---- Direct PhonePe / UPI (0% fee, dynamic QR + UTR verification) ----
  UPI_ID: '9263602455@ibl',
  UPI_NAME: 'PixelForge',

  // ---- Anti-Bot Protection (Optional Cloudflare Turnstile — paste public Site Key) ----
  // Leave blank to use built-in honeypot + timing-trap + rate-limit cooldown shield.
  TURNSTILE_SITE_KEY: '',

  // ---- Razorpay (unused while direct PhonePe UPI is active — PUBLIC Key ID only) ----
  RAZORPAY_KEY_ID: '',
  RAZORPAY_VERIFY_URL: '',

  // ---- Storage buckets ----
  BUCKETS: {
    resumes: 'resumes',
    avatars: 'avatars',
    projectMedia: 'project-media',
    siteAssets: 'site-assets',
  },

  // ---- Limits ----
  MAX_RESUME_MB: 5,
  MAX_IMAGE_MB: 3,
  MAX_EXTRA_IMAGES: 5,

  // ---- Fallback socials (leave blank until you add your real profile URLs; override anytime in Admin Content) ----
  SOCIALS: {
    whatsapp: '',   // auto-built from WHATSAPP
    instagram: '',
    facebook: '',
    github: '',
    linkedin: '',
    x: '',
    telegram: '',
    youtube: '',
  },
};

// WhatsApp deep link with pre-filled message
export function waLink(message = 'Hi! I would like to get a portfolio website built.') {
  return `https://wa.me/${CONFIG.WHATSAPP}?text=${encodeURIComponent(message)}`;
}

export const money = (n) => {
  const num = Number(n || 0);
  const hasDecimals = Math.round(num * 100) % 100 !== 0;
  return '₹' + num.toLocaleString('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
};

// Exact 50/50 split preserving .50 paise (e.g. 499 -> 249.5 + 249.5, 999 -> 499.5 + 499.5)
export function halfSplit(total) {
  const paise = Math.round(Number(total || 0) * 100);
  const firstPaise = Math.floor(total === 0 ? 0 : paise / 2);
  const secondPaise = paise - firstPaise;
  return {
    first: firstPaise / 100,
    second: secondPaise / 100,
    firstPaise,
    secondPaise,
  };
}

// Direct UPI deep link with exact auto-filled amount (e.g. 249.50 / 499.50)
export function upiLink(amount, note = 'PixelForge Payment') {
  const am = Number(amount || 0).toFixed(2);
  const params = new URLSearchParams({
    pa: CONFIG.UPI_ID,
    pn: CONFIG.UPI_NAME || CONFIG.BRAND,
    am,
    cu: 'INR',
    tn: note,
  });
  return `upi://pay?${params.toString().replace(/%40/g, '@')}`;
}
