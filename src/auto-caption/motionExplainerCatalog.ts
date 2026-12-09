import { EXPLAINER_SVG_CATALOG } from './explainerSvgCatalog';

export type ExplainerIconCategory =
  | 'claude_diagrams'
  | 'arrows_connectors'
  | 'math'
  | 'arrows'
  | 'status'
  | 'numbers'
  | 'ai_tech'
  | 'business'
  | 'commerce'
  | 'media'
  | 'lifestyle';

export interface ExplainerIconDef {
  id: string;
  label: string;
  category: ExplainerIconCategory;
  keywords: string[];
  format?: 'png' | 'svg';
}

const LEGACY_PNG_ICONS: ExplainerIconDef[] = [
  // Math & Operators (8)
  { id: 'op_plus', label: 'Plus (+)', category: 'math', keywords: ['plus', 'add', 'more', 'যোগ', 'বেশি', 'লাভ'] },
  { id: 'op_minus', label: 'Minus (-)', category: 'math', keywords: ['minus', 'less', 'remove', 'বিয়োগ', 'কম', 'ক্ষতি'] },
  { id: 'op_multiply', label: 'Multiply (×)', category: 'math', keywords: ['multiply', 'times', 'cross', 'গুণ', 'বেড়ে'] },
  { id: 'op_divide', label: 'Divide (÷)', category: 'math', keywords: ['divide', 'split', 'ভাগ', 'অংশ'] },
  { id: 'op_equals', label: 'Equals (=)', category: 'math', keywords: ['equals', 'result', 'total', 'সমান', 'ফলাফল', 'মোট'] },
  { id: 'op_percent', label: 'Percent (%)', category: 'math', keywords: ['percent', 'discount', 'margin', 'শতাংশ', 'ছাড়', 'পার্সেন্ট'] },
  { id: 'op_greater', label: 'Greater (>)', category: 'math', keywords: ['greater', 'more than', 'better', 'বড়', 'চেয়ে বেশি'] },
  { id: 'op_less', label: 'Less (<)', category: 'math', keywords: ['less than', 'smaller', 'কম', 'চেয়ে কম'] },

  // Arrows & Connectors (8)
  { id: 'arrow_right', label: 'Arrow Right', category: 'arrows', keywords: ['next', 'to', 'step', 'তারপর', 'ফলে', 'থেকে'] },
  { id: 'arrow_left', label: 'Arrow Left', category: 'arrows', keywords: ['back', 'return', 'ফিরে', 'আগে'] },
  { id: 'arrow_up', label: 'Arrow Up', category: 'arrows', keywords: ['up', 'grow', 'increase', 'উপরে', 'বাড়ে', 'উন্নতি'] },
  { id: 'arrow_down', label: 'Arrow Down', category: 'arrows', keywords: ['down', 'drop', 'next row', 'নিচে', 'কমে'] },
  { id: 'arrow_up_right', label: 'Growth Arrow', category: 'arrows', keywords: ['growth', 'profit', 'scale', 'সফল', 'আয়', 'গ্রোথ'] },
  { id: 'arrow_curved_right', label: 'Curved Flow', category: 'arrows', keywords: ['flow', 'lead', 'প্রবাহ', 'ধাপ'] },
  { id: 'arrow_loop', label: 'Loop / Cycle', category: 'arrows', keywords: ['repeat', 'cycle', 'আবার', 'নিয়মিত', 'সবসময়'] },
  { id: 'arrow_split', label: 'Branch Split', category: 'arrows', keywords: ['branch', 'choice', 'option', 'ভাগ', 'দিক'] },

  // Status, Badges & Callouts (24)
  { id: 'check_green', label: 'Checkmark ✓', category: 'status', keywords: ['yes', 'right', 'good', 'done', 'সঠিক', 'হ্যাঁ', 'ভালো'] },
  { id: 'cross_red', label: 'Cross ✗', category: 'status', keywords: ['no', 'wrong', 'avoid', 'stop', 'ভুল', 'না', 'বাদ'] },
  { id: 'question_mark', label: 'Question ?', category: 'status', keywords: ['question', 'why', 'how', 'what', 'কেন', 'কিভাবে', 'প্রশ্ন', 'কী'] },
  { id: 'exclamation', label: 'Alert !', category: 'status', keywords: ['alert', 'important', 'hook', 'জরুরি', 'সাবধান', 'গুরুত্বপূর্ণ'] },
  { id: 'warning_amber', label: 'Warning', category: 'status', keywords: ['warning', 'risk', 'mistake', 'ভুল', 'ঝুঁকি', 'সতর্ক'] },
  { id: 'info_circle', label: 'Info (i)', category: 'status', keywords: ['info', 'tip', 'note', 'তথ্য', 'টিপস', 'জানুন'] },
  { id: 'dot_node', label: 'Bullet Dot', category: 'status', keywords: ['bullet', 'point', 'পয়েন্ট'] },
  { id: 'chevron_right', label: 'Chevron ›', category: 'status', keywords: ['next', 'point', 'ধাপ'] },
  { id: 'star_gold', label: 'Gold Star', category: 'status', keywords: ['star', 'best', 'top', 'সেরা', 'টপ', 'স্টার'] },
  { id: 'verified_shield', label: 'Verified Shield', category: 'status', keywords: ['safe', 'trust', 'verified', 'নিরাপদ', 'বিশ্বাস', 'ভেরিফাইড'] },
  { id: 'vs_badge', label: 'VS Badge', category: 'status', keywords: ['versus', 'vs', 'compare', 'বনাম', 'তুলনা'] },
  { id: 'free_badge', label: 'FREE Badge', category: 'status', keywords: ['free', 'zero cost', 'ফ্রি', 'বিনামূল্যে'] },
  { id: 'pro_badge', label: 'PRO Badge', category: 'status', keywords: ['pro', 'vip', 'premium', 'প্রো', 'সেরা'] },
  { id: 'new_badge', label: 'NEW Badge', category: 'status', keywords: ['new', 'latest', 'নতুন', 'আপডেট'] },
  { id: 'award_ribbon', label: 'Award Ribbon', category: 'status', keywords: ['award', 'prize', 'recognition', 'পুরস্কার', 'স্বীকৃতি', 'সম্মাননা'] },
  { id: 'medal_winner', label: 'Winner Medal', category: 'status', keywords: ['medal', 'champion', 'winner', 'মেডেল', 'বিজয়ী', 'চ্যাম্পিয়ন'] },
  { id: 'crown_vip', label: 'VIP Crown', category: 'status', keywords: ['crown', 'king', 'vip', 'রাজা', 'মুকুট', 'ভিআইপি', 'সেরা'] },
  { id: 'gem_diamond', label: 'Diamond Gem', category: 'status', keywords: ['diamond', 'gem', 'luxury', 'হীরা', 'রত্ন', 'মূল্যবান'] },
  { id: 'flame_viral', label: 'Viral Flame', category: 'status', keywords: ['viral', 'trending', 'fire', 'ভাইরাল', 'জনপ্রিয়', 'আগুন'] },
  { id: 'thumbs_down', label: 'Thumbs Down', category: 'status', keywords: ['dislike', 'bad', 'negative', 'অপছন্দ', 'খারাপ', 'নেতিবাচক'] },
  { id: 'zap_boost', label: 'Zap Flash', category: 'status', keywords: ['zap', 'fast', 'instant', 'তড়িৎ', 'ঝলক', 'তাত্ক্ষণিক'] },
  { id: 'sun_bright', label: 'Sun Bright', category: 'status', keywords: ['sun', 'day', 'light', 'সূর্য', 'দিন', 'আলো', 'উজ্জ্বল'] },
  { id: 'moon_night', label: 'Moon Night', category: 'status', keywords: ['moon', 'night', 'dark', 'চাঁদ', 'রাত', 'অন্ধকার'] },
  { id: 'shield_alert', label: 'Shield Alert', category: 'status', keywords: ['alert', 'risk', 'hazard', 'ঝুঁকি', 'বিপদ', 'সতর্কতা'] },
  { id: 'shield_safe', label: 'Shield Safe', category: 'status', keywords: ['secure', 'shield', 'safe', 'নিরাপত্তা', 'ঢাল', 'সুরক্ষা'] },
  { id: 'alarm_urgent', label: 'Alarm Clock', category: 'status', keywords: ['alarm', 'urgent', 'wake', 'অ্যালার্ম', 'জরুরি', 'সতর্কবার্তা'] },

  // Numbers 1..10 (10)
  { id: 'num_1', label: 'Number 1', category: 'numbers', keywords: ['1', 'one', 'first', 'এক', '১', 'প্রথম'] },
  { id: 'num_2', label: 'Number 2', category: 'numbers', keywords: ['2', 'two', 'second', 'দুই', '২', 'দ্বিতীয়'] },
  { id: 'num_3', label: 'Number 3', category: 'numbers', keywords: ['3', 'three', 'third', 'তিন', '৩', 'তৃতীয়'] },
  { id: 'num_4', label: 'Number 4', category: 'numbers', keywords: ['4', 'four', 'fourth', 'চার', '৪', 'চতুর্থ'] },
  { id: 'num_5', label: 'Number 5', category: 'numbers', keywords: ['5', 'five', 'fifth', 'পাঁচ', '৫', 'পঞ্চম'] },
  { id: 'num_6', label: 'Number 6', category: 'numbers', keywords: ['6', 'six', 'ছয়', '৬'] },
  { id: 'num_7', label: 'Number 7', category: 'numbers', keywords: ['7', 'seven', 'সাত', '৭'] },
  { id: 'num_8', label: 'Number 8', category: 'numbers', keywords: ['8', 'eight', 'আট', '৮'] },
  { id: 'num_9', label: 'Number 9', category: 'numbers', keywords: ['9', 'nine', 'নয়', '৯'] },
  { id: 'num_10', label: 'Number 10', category: 'numbers', keywords: ['10', 'ten', 'দশ', '১০'] },

  // AI & Tech (30)
  { id: 'ai_badge', label: 'AI Badge', category: 'ai_tech', keywords: ['ai', 'artificial intelligence', 'এআই', 'কৃত্রিম বুদ্ধিমত্তা'] },
  { id: 'ai_brain', label: 'AI Brain', category: 'ai_tech', keywords: ['brain', 'neural', 'mind', 'intellect', 'ai', 'ব্রেন', 'বুদ্ধি', 'মেধা', 'এআই', 'চিন্তা'] },
  { id: 'ai_magic_wand', label: 'Magic Wand', category: 'ai_tech', keywords: ['magic', 'wand', 'generate', 'auto', 'জাদু', 'অটোমেটিক', 'তৈরি', 'ম্যাজিক'] },
  { id: 'bot_ai', label: 'AI Robot', category: 'ai_tech', keywords: ['bot', 'robot', 'chatbot', 'automation', 'বট', 'অটোমেশন'] },
  { id: 'bot_chat', label: 'Chatbot AI', category: 'ai_tech', keywords: ['chatbot', 'bot', 'assistant', 'বট', 'চ্যাটবট', 'সহকারী'] },
  { id: 'database_stack', label: 'Database', category: 'ai_tech', keywords: ['database', 'data', 'storage', 'sql', 'ডেটাবেস', 'তথ্য', 'সংরক্ষণ'] },
  { id: 'server_rack', label: 'Server Rack', category: 'ai_tech', keywords: ['server', 'hosting', 'cloud', 'সার্ভার', 'হোস্টিং', 'ক্লাউড'] },
  { id: 'terminal_cli', label: 'Terminal CLI', category: 'ai_tech', keywords: ['terminal', 'code', 'command', 'bash', 'টার্মিনাল', 'কোড', 'কমান্ড'] },
  { id: 'circuit_node', label: 'Circuit Board', category: 'ai_tech', keywords: ['circuit', 'hardware', 'chip', 'iot', 'সার্কিট', 'চিপ', 'হার্ডওয়্যার'] },
  { id: 'cpu_chip', label: 'CPU Chip', category: 'ai_tech', keywords: ['chip', 'processor', 'hardware', 'tech', 'চিপ', 'প্রযুক্তি'] },
  { id: 'workflow_nodes', label: 'Workflow Nodes', category: 'ai_tech', keywords: ['workflow', 'automation', 'pipeline', 'ওয়ার্কফ্লো', 'অটোমেশন', 'ধাপ'] },
  { id: 'layers_stack', label: 'Layers Stack', category: 'ai_tech', keywords: ['layer', 'stack', 'multilevel', 'লেয়ার', 'স্তর', 'ধাপ'] },
  { id: 'network_mesh', label: 'Network Mesh', category: 'ai_tech', keywords: ['network', 'connect', 'mesh', 'নেটওয়ার্ক', 'সংযোগ', 'কানেকশন'] },
  { id: 'code_brackets', label: 'Code </>', category: 'ai_tech', keywords: ['code', 'programming', 'software', 'app', 'কোড', 'সফটওয়্যার', 'অ্যাপ'] },
  { id: 'cloud_sync', label: 'Cloud Sync', category: 'ai_tech', keywords: ['cloud', 'online', 'server', 'ক্লাউড', 'সার্ভার'] },
  { id: 'cloud_upload', label: 'Cloud Upload', category: 'ai_tech', keywords: ['upload', 'cloud', 'backup', 'আপলোড', 'ক্লাউড', 'ব্যাকআপ'] },
  { id: 'cloud_download', label: 'Cloud Download', category: 'ai_tech', keywords: ['download', 'save', 'fetch', 'ডাউনলোড', 'সংগ্রহ', 'সেভ'] },
  { id: 'globe_web', label: 'Globe / Web', category: 'ai_tech', keywords: ['web', 'internet', 'website', 'google', 'ওয়েবসাইট', 'ইন্টারনেট', 'অনলাইন'] },
  { id: 'laptop', label: 'Laptop', category: 'ai_tech', keywords: ['laptop', 'computer', 'pc', 'work', 'ল্যাপটপ', 'কম্পিউটার'] },
  { id: 'monitor_screen', label: 'Monitor Screen', category: 'ai_tech', keywords: ['monitor', 'display', 'desktop', 'মনিটর', 'পিসি', 'স্ক্রিন'] },
  { id: 'tablet_ipad', label: 'Tablet iPad', category: 'ai_tech', keywords: ['tablet', 'ipad', 'pad', 'ট্যাবলেট', 'আইপ্যাড', 'ট্যাব'] },
  { id: 'smartphone', label: 'Smartphone', category: 'ai_tech', keywords: ['phone', 'mobile', 'iphone', 'android', 'ফোন', 'মোবাইল'] },
  { id: 'phone_charge', label: 'Phone Charging', category: 'ai_tech', keywords: ['charge', 'battery', 'power', 'চার্জ', 'ব্যাটারি', 'বিদ্যুৎ'] },
  { id: 'wifi_signal', label: 'Wi-Fi / Signal', category: 'ai_tech', keywords: ['wifi', 'network', 'speed', 'নেটওয়ার্ক', 'ওয়াইফাই'] },
  { id: 'lock_security', label: 'Security Lock', category: 'ai_tech', keywords: ['lock', 'security', 'privacy', 'password', 'লক', 'সিকিউরিটি', 'পাসওয়ার্ড'] },
  { id: 'key_access', label: 'Key Access', category: 'ai_tech', keywords: ['key', 'secret', 'unlock', 'চাবি', 'রহস্য', 'গোপন'] },
  { id: 'key_master', label: 'Master Key', category: 'ai_tech', keywords: ['key', 'master', 'access', 'চাবি', 'মাস্টার কি', 'অ্যাক্সেস'] },
  { id: 'fingerprint_bio', label: 'Fingerprint Biometric', category: 'ai_tech', keywords: ['fingerprint', 'biometric', 'auth', 'ফিঙ্গারপ্রিন্ট', 'বায়োমেট্রিক'] },

  // Business, Finance & Charts (37)
  { id: 'chart_up', label: 'Chart Up', category: 'business', keywords: ['growth', 'profit', 'sales', 'আয়', 'উন্নতি', 'বিক্রি'] },
  { id: 'chart_down', label: 'Chart Down', category: 'business', keywords: ['loss', 'drop', 'decline', 'লস', 'ক্ষতি', 'কমছে'] },
  { id: 'trend_rising', label: 'Rising Trend', category: 'business', keywords: ['rising', 'growth', 'bullish', 'বৃদ্ধি', 'ঊর্ধ্বমুখী', 'উন্নতি'] },
  { id: 'trend_falling', label: 'Falling Trend', category: 'business', keywords: ['falling', 'drop', 'bearish', 'পতন', 'কমছে', 'হ্রাস'] },
  { id: 'bar_chart', label: 'Bar Chart', category: 'business', keywords: ['data', 'analytics', 'stats', 'ডেটা', 'রিপোর্ট', 'পরিসংখ্যান'] },
  { id: 'bar_analytics', label: 'Bar Analytics', category: 'business', keywords: ['bar chart', 'stats', 'data', 'বার চার্ট', 'পরিসংখ্যান', 'গ্রাফ'] },
  { id: 'line_analytics', label: 'Line Analytics', category: 'business', keywords: ['analytics', 'chart', 'metrics', 'অ্যানালিটিক্স', 'চার্ট', 'সূচক'] },
  { id: 'pie_chart', label: 'Pie Chart', category: 'business', keywords: ['share', 'budget', 'percentage', 'বাজেট', 'শেয়ার'] },
  { id: 'pie_budget', label: 'Budget Pie', category: 'business', keywords: ['pie', 'allocation', 'shares', 'পাই চার্ট', 'বণ্টন', 'শেয়ার'] },
  { id: 'bank_landmark', label: 'Bank Landmark', category: 'business', keywords: ['bank', 'finance', 'institution', 'ব্যাংক', 'অর্থনীতি', 'প্রতিষ্ঠান'] },
  { id: 'wallet_cash', label: 'Wallet Cash', category: 'business', keywords: ['wallet', 'cash', 'funds', 'ওয়ালেট', 'ক্যাশ', 'মানিব্যাগ'] },
  { id: 'credit_card', label: 'Credit Card', category: 'business', keywords: ['card', 'credit card', 'payment', 'কার্ড', 'ক্রেডিট কার্ড', 'পেমেন্ট'] },
  { id: 'dollar_coin', label: 'Dollar ($)', category: 'business', keywords: ['dollar', 'usd', 'income', 'earn', 'ডলার', 'ইনকাম', 'আয়'] },
  { id: 'taka_coin', label: 'Taka (৳)', category: 'business', keywords: ['taka', 'bdt', 'money', 'price', 'টাকা', 'দাম', 'বেতন', 'পুঁজি'] },
  { id: 'coins_stack', label: 'Coins Stack', category: 'business', keywords: ['coins', 'gold', 'wealth', 'কয়েন', 'টাকা', 'সম্পদ', 'সোনা'] },
  { id: 'piggy_savings', label: 'Piggy Bank', category: 'business', keywords: ['savings', 'save money', 'deposit', 'সঞ্চয়', 'জমা', 'সেভিংস'] },
  { id: 'banknote_bill', label: 'Banknote Bill', category: 'business', keywords: ['note', 'cash', 'paper money', 'নোট', 'টাকা', 'নগদ'] },
  { id: 'money_bag', label: 'Money Bag', category: 'business', keywords: ['wealth', 'profit', 'revenue', 'লাভ', 'সম্পদ', 'ইনকাম'] },
  { id: 'receipt_invoice', label: 'Receipt Invoice', category: 'business', keywords: ['receipt', 'invoice', 'bill', 'রশিদ', 'বিল', 'ইনভয়েস'] },
  { id: 'percent_circle', label: 'Percent Circle', category: 'business', keywords: ['percent', 'ratio', 'portion', 'শতাংশ', 'হার', 'অনুপাত'] },
  { id: 'calculator_math', label: 'Calculator', category: 'business', keywords: ['calculator', 'calculate', 'math', 'হিসাব', 'ক্যালকুলেটর', 'গণনা'] },
  { id: 'balance_scale', label: 'Balance Scale', category: 'business', keywords: ['scale', 'justice', 'balance', 'আইন', 'ভারসাম্য', 'পাল্লা', 'সমতা'] },
  { id: 'briefcase', label: 'Business Case', category: 'business', keywords: ['business', 'job', 'career', 'ব্যবসা', 'চাকরি', 'অফিস'] },
  { id: 'handshake', label: 'Partnership', category: 'business', keywords: ['deal', 'partner', 'trust', 'client', 'ডিল', 'ক্লায়েন্ট', 'চুক্তি'] },
  { id: 'target_bullseye', label: 'Target Goal', category: 'business', keywords: ['target', 'goal', 'focus', 'aim', 'টার্গেট', 'লক্ষ্য'] },
  { id: 'trophy', label: 'Trophy', category: 'business', keywords: ['win', 'success', 'champion', 'জয়', 'সফলতা'] },
  { id: 'rocket', label: 'Rocket Launch', category: 'business', keywords: ['launch', 'fast', 'scale', 'boost', 'দ্রুত', 'এগিয়ে', 'বুস্ট'] },
  { id: 'lightbulb', label: 'Idea Bulb', category: 'business', keywords: ['idea', 'concept', 'smart', 'আইডিয়া', 'বুদ্ধি', 'পরিকল্পনা'] },
  { id: 'gear_settings', label: 'Gear / System', category: 'business', keywords: ['system', 'setting', 'process', 'সিস্টেম', 'সেটিংস', 'কাজ'] },
  { id: 'checklist', label: 'Checklist', category: 'business', keywords: ['list', 'plan', 'steps', 'তালিকা', 'প্ল্যান'] },
  { id: 'clipboard_done', label: 'Clipboard Done', category: 'business', keywords: ['clipboard', 'task', 'checklist', 'ক্লিপবোর্ড', 'কাজ', 'সম্পন্ন'] },
  { id: 'file_document', label: 'Document File', category: 'business', keywords: ['document', 'pdf', 'report', 'দলিল', 'প্রতিবেদন', 'কাগজ'] },
  { id: 'clock_time', label: 'Clock / Time', category: 'business', keywords: ['time', 'fast', 'hour', 'minute', 'সময়', 'ঘণ্টা', 'মিনিট', 'দ্রুত'] },
  { id: 'calendar', label: 'Calendar', category: 'business', keywords: ['day', 'month', 'schedule', 'দিন', 'মাস', 'বছর', 'তারিখ'] },
  { id: 'calendar_done', label: 'Calendar Done', category: 'business', keywords: ['schedule', 'event', 'deadline', 'তারিখ', 'সময়সূচী', 'ডেডলাইন'] },
  { id: 'timer_speed', label: 'Timer Speed', category: 'business', keywords: ['timer', 'stopwatch', 'seconds', 'টাইমার', 'স্টপওয়াচ', 'সেকেন্ড'] },
  { id: 'hourglass_wait', label: 'Hourglass Wait', category: 'business', keywords: ['hourglass', 'wait', 'pending', 'অপেক্ষা', 'সময়', 'ধৈর্য'] },
  { id: 'flag_goal', label: 'Milestone Flag', category: 'business', keywords: ['milestone', 'finish', 'goal', 'ধাপ', 'লক্ষ্য'] },
  { id: 'magnet', label: 'Magnet / Leads', category: 'business', keywords: ['attract', 'customer', 'lead', 'আকর্ষণ', 'কাস্টমার'] },
  { id: 'funnel_sales', label: 'Sales Funnel', category: 'business', keywords: ['sales funnel', 'conversion', 'পাইপলাইন', 'বিক্রি ফানেল', 'কনভার্সন'] },

  // E-Commerce, Industry & Real Estate (29)
  { id: 'shop_store', label: 'Shop / Store', category: 'commerce', keywords: ['shop', 'store', 'ecommerce', 'দোকান', 'শপ', 'স্টোর'] },
  { id: 'storefront_shop', label: 'Storefront Shop', category: 'commerce', keywords: ['store', 'boutique', 'outlet', 'দোকান', 'আউটলেট', 'শো-রুম'] },
  { id: 'cart_buy', label: 'Shopping Cart', category: 'commerce', keywords: ['buy', 'cart', 'order', 'কিনুন', 'অর্ডার'] },
  { id: 'shopping_bag', label: 'Shopping Bag', category: 'commerce', keywords: ['bag', 'shopping', 'retail', 'ব্যাগ', 'কেনাকাটা', 'শপিং'] },
  { id: 'price_tag', label: 'Price Tag', category: 'commerce', keywords: ['price', 'cost', 'tag', 'দাম', 'মূল্য', 'ট্যাগ'] },
  { id: 'tags_bundle', label: 'Tags Bundle', category: 'commerce', keywords: ['tags', 'discount', 'offer', 'ট্যাগ', 'অফার', 'ছাড়'] },
  { id: 'package_box', label: 'Package Box', category: 'commerce', keywords: ['product', 'parcel', 'পণ্য', 'প্রোডাক্ট', 'পার্সেল'] },
  { id: 'package_verified', label: 'Verified Package', category: 'commerce', keywords: ['parcel', 'package', 'delivered', 'পার্সেল', 'প্যাকেজ', 'ডেলিভারি'] },
  { id: 'delivery_truck', label: 'Delivery Truck', category: 'commerce', keywords: ['delivery', 'shipping', 'ডেলিভারি', 'হোম ডেলিভারি'] },
  { id: 'shipping_fast', label: 'Express Shipping', category: 'commerce', keywords: ['shipping', 'courier', 'fast', 'কুরিয়ার', 'শিপিং', 'ডেলিভারি'] },
  { id: 'barcode_scan', label: 'Barcode Scan', category: 'commerce', keywords: ['barcode', 'scan', 'pos', 'বারকোড', 'স্ক্যান', 'বিক্রি'] },
  { id: 'qr_scan', label: 'QR Code Scan', category: 'commerce', keywords: ['qr', 'qr code', 'scan', 'কিউআর', 'স্ক্যান', 'পেমেন্ট'] },
  { id: 'ticket_pass', label: 'Ticket Pass', category: 'commerce', keywords: ['ticket', 'pass', 'entry', 'টিকিট', 'পাস', 'প্রবেশ'] },
  { id: 'building_office', label: 'Corporate Office', category: 'commerce', keywords: ['office', 'building', 'company', 'অফিস', 'ভবন', 'কোম্পানি'] },
  { id: 'user_signup', label: 'New User Register', category: 'commerce', keywords: ['signup', 'register', 'join', 'নিবন্ধন', 'যুক্ত', 'নতুন ইউজার'] },
  { id: 'gift_box', label: 'Gift / Bonus', category: 'commerce', keywords: ['gift', 'bonus', 'offer', 'গিফট', 'বোনাস', 'অফার'] },
  { id: 'clothing_shirt', label: 'Fashion / Cloth', category: 'commerce', keywords: ['fashion', 'cloth', 'dress', 'saree', 'পোশাক', 'শার্ট', 'শাড়ি', 'জামা'] },
  { id: 'food_plate', label: 'Food / Kitchen', category: 'commerce', keywords: ['food', 'restaurant', 'cook', 'খাবার', 'রান্না', 'রেস্টুরেন্ট'] },
  { id: 'factory_gear', label: 'Factory / Industry', category: 'commerce', keywords: ['factory', 'manufacture', 'কারখানা', 'উৎপাদন'] },
  { id: 'car_transport', label: 'Car / Transport', category: 'commerce', keywords: ['car', 'vehicle', 'গাড়ি', 'যানবাহন'] },
  { id: 'car_auto', label: 'Auto Vehicle', category: 'commerce', keywords: ['automobile', 'vehicle', 'drive', 'অটোমোবাইল', 'গাড়ি', 'ড্রাইভ'] },
  { id: 'home_building', label: 'Home / Real Estate', category: 'commerce', keywords: ['home', 'house', 'real estate', 'বাড়ি', 'বাসা', 'ফ্ল্যাট'] },
  { id: 'home_villa', label: 'Home Villa', category: 'commerce', keywords: ['villa', 'mansion', 'residence', 'ভিলা', 'বাড়ি', "বাসভবন"] },
  { id: 'plane_travel', label: 'Travel / Flight', category: 'commerce', keywords: ['travel', 'visa', 'flight', 'ভ্রমণ', 'বিদেশ', 'ভিসা'] },
  { id: 'plane_flight', label: 'Plane Flight', category: 'commerce', keywords: ['flight', 'airline', 'airport', 'বিমান', 'ফ্লাইট', 'এয়ারপোর্ট'] },
  { id: 'ship_import', label: 'Cargo Ship', category: 'commerce', keywords: ['ship', 'cargo', 'import', 'জাহাজ', 'আমদানি', 'রপ্তানি'] },

  // Media & Social Platforms (26)
  { id: 'camera_video', label: 'Video / Camera', category: 'media', keywords: ['video', 'youtube', 'reel', 'camera', 'ভিডিও', 'ক্যামেরা', 'ইউটিউব'] },
  { id: 'mic_podcast', label: 'Mic / Audio', category: 'media', keywords: ['voice', 'audio', 'podcast', 'কথা', 'ভয়েস', 'অডিও'] },
  { id: 'play_button', label: 'Play Video', category: 'media', keywords: ['play', 'watch', 'stream', 'দেখুন', 'শুরু'] },
  { id: 'bell_notify', label: 'Bell / Notify', category: 'media', keywords: ['subscribe', 'notify', 'সাবস্ক্রাইব', 'নোটিফিকেশন'] },
  { id: 'chat_bubble', label: 'Chat / Message', category: 'media', keywords: ['message', 'comment', 'inbox', 'মেসেজ', 'ইনবক্স', 'কমেন্ট'] },
  { id: 'comment_chat', label: 'Comment Chat', category: 'media', keywords: ['comment', 'talk', 'feedback', 'মন্তব্য', 'মতামত', 'কমেন্ট'] },
  { id: 'user_person', label: 'User / Creator', category: 'media', keywords: ['user', 'person', 'creator', 'মানুষ', 'আপনি', 'গ্রাহক'] },
  { id: 'users_audience', label: 'Audience Users', category: 'media', keywords: ['audience', 'community', 'crowd', 'দর্শক', 'শ্রোতা', 'কমিউনিটি'] },
  { id: 'user_verified', label: 'Verified User', category: 'media', keywords: ['verified', 'authentic', 'official', 'ভেরিফাইড', 'অফিসিয়াল', 'বিশ্বস্ত'] },
  { id: 'megaphone_promo', label: 'Megaphone Promo', category: 'media', keywords: ['megaphone', 'announce', 'promo', 'ঘোষণা', 'প্রচার', 'মাইক'] },
  { id: 'share_viral', label: 'Share Viral', category: 'media', keywords: ['share', 'send', 'social', 'শেয়ার', 'পাঠান', 'ফরওয়ার্ড'] },
  { id: 'send_dm', label: 'Send Message', category: 'media', keywords: ['send', 'dm', 'paper plane', 'পাঠান', 'মেসেজ', 'ইনবক্স'] },
  { id: 'mail_inbox', label: 'Email Inbox', category: 'media', keywords: ['email', 'mail', 'letter', 'ইমেইল', 'চিঠি', 'ডাক'] },
  { id: 'eye_views', label: 'Eye Views', category: 'media', keywords: ['view', 'impression', 'watch', 'ভিউ', 'দেখা', 'চোখ'] },
  { id: 'click_cta', label: 'Mouse Click', category: 'media', keywords: ['click', 'cta', 'pointer', 'ক্লিক', 'বাটন', 'পয়েন্টার'] },
  { id: 'funnel_leads', label: 'Lead Funnel', category: 'media', keywords: ['funnel', 'filter', 'leads', 'ফানেল', 'ফিল্টার', 'লিড'] },
  { id: 'youtube_creator', label: 'YouTube Creator', category: 'media', keywords: ['youtube', 'video', 'channel', 'ইউটিউব', 'চ্যানেল', 'ভিডিও'] },
  { id: 'instagram_reel', label: 'Instagram Reel', category: 'media', keywords: ['instagram', 'reel', 'post', 'ইনস্টাগ্রাম', 'রিল', 'পোস্ট'] },
  { id: 'facebook_page', label: 'Facebook Page', category: 'media', keywords: ['facebook', 'fb', 'social', 'ফেসবুক', 'পেজ', 'গ্রুপ'] },
  { id: 'link_url', label: 'Link URL', category: 'media', keywords: ['link', 'url', 'website', 'লিঙ্ক', 'ইউআরএল', 'ওয়েবসাইট'] },
  { id: 'clapper_action', label: 'Clapperboard Action', category: 'media', keywords: ['clapper', 'movie', 'shoot', 'অ্যাকশন', 'মুভি', 'শুটিং'] },
  { id: 'film_reel', label: 'Film Reel', category: 'media', keywords: ['cinema', 'film', 'movie', 'সিনেমা', 'চলচ্চিত্র', 'রিল'] },
  { id: 'headphones_audio', label: 'Headphones Audio', category: 'media', keywords: ['headphone', 'audio', 'listen', 'হেডফোন', 'গান', 'শুনুন'] },
  { id: 'radio_live', label: 'Radio Live', category: 'media', keywords: ['radio', 'live', 'broadcast', 'রেডিও', 'লাইভ', 'প্রচার'] },

  // Education, Science, Health & Lifestyle (36)
  { id: 'heart_like', label: 'Heart / Love', category: 'lifestyle', keywords: ['love', 'like', 'health', 'পছন্দ', 'ভালোবাসা'] },
  { id: 'heart_pulse', label: 'Heart Pulse', category: 'lifestyle', keywords: ['heart', 'pulse', 'vital', 'হৃদস্পন্দন', 'পালস', 'জীবন'] },
  { id: 'thumbs_up', label: 'Thumbs Up', category: 'lifestyle', keywords: ['like', 'approve', 'great', 'দারুণ', 'চমৎকার'] },
  { id: 'bolt_energy', label: 'Lightning Bolt', category: 'lifestyle', keywords: ['power', 'fast', 'instant', 'শক্তি', 'দ্রুত', 'নিমেষেই'] },
  { id: 'book_learn', label: 'Book / Learn', category: 'lifestyle', keywords: ['learn', 'course', 'study', 'শিক্ষা', 'কোর্স', 'বই', 'শিখুন'] },
  { id: 'grad_cap', label: 'Graduation Cap', category: 'lifestyle', keywords: ['graduation', 'degree', 'university', 'গ্র্যাজুয়েশন', 'ডিগ্রি', 'বিশ্ববিদ্যালয়'] },
  { id: 'school_academy', label: 'Academy School', category: 'lifestyle', keywords: ['school', 'college', 'institute', 'স্কুল', 'কলেজ', 'একাডেমি'] },
  { id: 'microscope_lab', label: 'Microscope Lab', category: 'lifestyle', keywords: ['microscope', 'lab', 'research', 'অণুবীক্ষণ', 'ল্যাব', 'গবেষণা'] },
  { id: 'atom_science', label: 'Atom Science', category: 'lifestyle', keywords: ['atom', 'physics', 'science', 'পরমাণু', 'বিজ্ঞান', 'পদার্থ'] },
  { id: 'flask_formula', label: 'Flask Chemistry', category: 'lifestyle', keywords: ['flask', 'chemistry', 'experiment', 'রসায়ন', 'পরীক্ষা', 'বিজ্ঞান'] },
  { id: 'pen_edit', label: 'Pen / Write', category: 'lifestyle', keywords: ['write', 'script', 'design', 'লেখা', 'স্ক্রিপ্ট'] },
  { id: 'paintbrush_art', label: 'Paintbrush Art', category: 'lifestyle', keywords: ['paint', 'art', 'creative', 'আর্ট', 'রং', 'তুলি', 'শিল্প'] },
  { id: 'palette_color', label: 'Color Palette', category: 'lifestyle', keywords: ['palette', 'colors', 'design', 'রং', 'প্যালেট', 'ডিজাইন'] },
  { id: 'search_lens', label: 'Search', category: 'lifestyle', keywords: ['search', 'find', 'research', 'খোঁজা', 'রিসার্চ'] },
  { id: 'compass_guide', label: 'Compass Guide', category: 'lifestyle', keywords: ['compass', 'direction', 'guide', 'কম্পাস', 'দিক', 'নির্দেশনা'] },
  { id: 'map_location', label: 'Map Location', category: 'lifestyle', keywords: ['map', 'location', 'place', 'মানচিত্র', 'স্থান', 'ঠিকানা'] },
  { id: 'navigation_gps', label: 'Navigation GPS', category: 'lifestyle', keywords: ['gps', 'route', 'navigation', 'জিপিএস', 'রুট', 'পথ'] },
  { id: 'global_earth', label: 'Earth Globe', category: 'lifestyle', keywords: ['earth', 'world', 'planet', 'পৃথিবী', 'বিশ্ব', 'গ্রহ'] },
  { id: 'language_translate', label: 'Translate Language', category: 'lifestyle', keywords: ['translate', 'language', 'bengali', 'অনুবাদ', 'ভাষা', 'বাংলা'] },
  { id: 'leaf_eco', label: 'Organic / Leaf', category: 'lifestyle', keywords: ['organic', 'natural', 'farm', 'কৃষি', 'প্রাকৃতিক', 'অর্গানিক'] },
  { id: 'sprout_growth', label: 'Sprout Plant', category: 'lifestyle', keywords: ['sprout', 'plant', 'grow', 'চারা', 'গাছ', 'বৃক্ষ', 'বিকাশ'] },
  { id: 'recycle_eco', label: 'Recycle Eco', category: 'lifestyle', keywords: ['recycle', 'eco', 'green', 'পুনর্ব্যবহার', 'সবুজ', 'পরিবেশ'] },
  { id: 'med_cross', label: 'Medical / Health', category: 'lifestyle', keywords: ['health', 'doctor', 'medical', 'স্বাস্থ্য', 'ডাক্তার', 'ওষুধ'] },
  { id: 'doctor_steth', label: 'Doctor Stethoscope', category: 'lifestyle', keywords: ['doctor', 'stethoscope', 'clinic', 'ডাক্তার', 'স্টেথোস্কোপ', 'ক্লিনিক'] },
  { id: 'medicine_pill', label: 'Medicine Capsule', category: 'lifestyle', keywords: ['pill', 'medicine', 'drug', 'ওষুধ', 'ক্যাপসুল', 'ট্যাবলেট'] },
  { id: 'fitness_gym', label: 'Fitness Gym', category: 'lifestyle', keywords: ['gym', 'workout', 'fitness', 'ব্যায়াম', 'ফিটনেস', 'জিম'] },
  { id: 'apple_fresh', label: 'Fresh Apple', category: 'lifestyle', keywords: ['apple', 'fruit', 'diet', 'আপেল', 'ফল', 'পুষ্টি'] },
  { id: 'coffee_break', label: 'Coffee Cup', category: 'lifestyle', keywords: ['coffee', 'tea', 'break', 'কফি', 'চা', 'বিরতি'] },
  { id: 'utensils_dining', label: 'Dining Utensils', category: 'lifestyle', keywords: ['dining', 'food', 'eat', 'খাওয়া', 'রেস্তোরাঁ', 'খাবার'] },
  { id: 'sliders_adjust', label: 'Sliders Adjust', category: 'lifestyle', keywords: ['slider', 'control', 'tune', 'এডজাস্ট', 'নিয়ন্ত্রণ', 'টিউন'] },
  { id: 'paperclip_attach', label: 'Paperclip File', category: 'lifestyle', keywords: ['attach', 'clip', 'file', 'সংযুক্ত', 'ক্লিপ', 'ফাইল'] },
  { id: 'wrench_fix', label: 'Wrench Tool', category: 'lifestyle', keywords: ['wrench', 'fix', 'repair', 'মেরামত', 'রেঞ্চ', 'টুলস'] },
  { id: 'hammer_build', label: 'Hammer Tool', category: 'lifestyle', keywords: ['hammer', 'build', 'construction', 'হাতুড়ি', 'নির্মাণ', 'গড়া'] },
  { id: 'folder_files', label: 'Folder Files', category: 'lifestyle', keywords: ['folder', 'directory', 'archive', 'ফোল্ডার', 'নথি', 'সংরক্ষণ'] },
];

export const EXPLAINER_ICON_CATALOG: ExplainerIconDef[] = [
  ...EXPLAINER_SVG_CATALOG,
  ...LEGACY_PNG_ICONS,
];

export const EXPLAINER_ICON_MAP = new Map<string, ExplainerIconDef>(
  EXPLAINER_ICON_CATALOG.map((item) => [item.id, item])
);

export const EXPLAINER_ICON_IDS = new Set<string>(
  EXPLAINER_ICON_CATALOG.map((item) => item.id)
);

export function sanitizeExplainerIconId(rawId?: string): string {
  if (rawId === 'ai_sparkles' || rawId === 'sparkle_ai') return 'ai_badge';
  if (rawId && EXPLAINER_ICON_IDS.has(rawId)) return rawId;
  return 'svg_neural_net';
}

export function getExplainerIconUrl(iconId?: string): string {
  const safeId = sanitizeExplainerIconId(iconId);
  const def = EXPLAINER_ICON_MAP.get(safeId);
  if (def?.format === 'svg' || safeId.startsWith('svg_')) {
    return `/explainer-svg/${safeId}.svg`;
  }
  return `/explainer-icons/${safeId}.png`;
}

export function findFallbackIconId(
  text: string,
  index = 0,
  usedIconIds?: Set<string>
): string {
  const cleanText = (text || '')
    .toLowerCase()
    .replace(/[.,!?|।,:;'"`~()[\]{}<>/\\+*=_-]+/g, ' ')
    .trim();
  const tokens = cleanText.split(/\s+/).filter((t) => t.length >= 2);

  let bestId: string | null = null;
  let bestScore = 0;

  for (const item of EXPLAINER_ICON_CATALOG) {
    if (
      item.category === 'numbers' ||
      item.category === 'arrows' ||
      item.category === 'arrows_connectors' ||
      item.category === 'math'
    ) {
      continue;
    }

    let score = 0;
    const labelLower = item.label.toLowerCase();

    for (const kw of item.keywords) {
      const kwLower = kw.toLowerCase();
      if (!kwLower) continue;
      if (cleanText && cleanText.includes(kwLower)) {
        score += kwLower.length >= 4 ? 12 : 7;
      } else if (tokens.some((tok) => kwLower.includes(tok) || tok.includes(kwLower))) {
        score += 5;
      }
    }

    for (const tok of tokens) {
      if (labelLower.includes(tok) || item.id.toLowerCase().includes(tok)) {
        score += 6;
      }
    }

    if (score <= 0) continue;

    // Prefer vector SVGs slightly on ties and strongly avoid repeating already-used icons
    if (item.format === 'svg' || item.id.startsWith('svg_')) {
      score += 2;
    }
    if (usedIconIds?.has(item.id)) {
      score -= 30;
    }

    if (score > bestScore) {
      bestScore = score;
      bestId = item.id;
    }
  }

  if (bestId && bestScore >= 4 && !usedIconIds?.has(bestId)) {
    return bestId;
  }

  const fallbackPool = [
    'svg_brain_spark',
    'svg_scaling_x10',
    'svg_roi_tree',
    'svg_green_check_pro',
    'svg_sparkline_boom',
    'svg_okr_target',
    'svg_neural_net',
    'svg_hub_spoke',
    'svg_cashflow_pipe',
    'svg_brand_aura',
    'svg_rocket_boost',
    'svg_funnel_stage',
    'svg_mind_map',
    'svg_cycle_loop',
    'svg_pyramid_tiers',
    'svg_trophy_win',
    'svg_lightbulb_idea',
    'svg_gear_engine',
    'svg_shield_guard',
    'svg_chart_growth',
    'svg_video_play_paper',
    'svg_mic_studio',
    'svg_compass_north',
    'svg_crown_leader',
    'svg_clock_urgency',
    'svg_radar_scan',
    'svg_prism_spectrum',
    'svg_bridge_gap',
    'svg_puzzle_sync',
    'svg_magnet_leads',
    'svg_ab_split',
    'svg_ai_spark_chip',
    'svg_pie_share',
    'svg_checklist_flow',
    'svg_milestone_flag',
    'svg_scale_balance',
    'svg_cloud_infra',
    'svg_lock_vault',
    'svg_globe_reach',
    'svg_atom_core',
  ];

  const startIdx = Math.abs(index) % fallbackPool.length;
  for (let step = 0; step < fallbackPool.length; step++) {
    const candidate = fallbackPool[(startIdx + step) % fallbackPool.length];
    if (EXPLAINER_ICON_IDS.has(candidate) && !usedIconIds?.has(candidate)) {
      return candidate;
    }
  }
  return bestId && EXPLAINER_ICON_IDS.has(bestId) ? bestId : fallbackPool[startIdx];
}
