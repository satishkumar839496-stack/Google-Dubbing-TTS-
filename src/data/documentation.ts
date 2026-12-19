export type DocLang = 'hi' | 'en';

export interface DocWorkflowStep {
  stepNumber: string;
  title: string;
  summary: string;
  userControl: string;
}

export interface DocTechRow {
  capability: string;
  howItWorks: string;
  privacyScope: string;
}

export interface DocSection {
  id: string;
  number: string;
  title: string;
  status: 'ready' | 'planned';
  category: string;
  readTime: string;
  subtitle: string;
  overview: string;
  workflowSteps: DocWorkflowStep[];
  techMatrix: DocTechRow[];
  quickUsageSteps: string[];
  securityBoundaries: string[];
  plannedTopics?: string[];
}

export const DOCUMENTATION_CHAPTERS: Record<DocLang, DocSection[]> = {
  hi: [
    {
      id: 'studio-tts',
      number: '01',
      title: 'Studio & Multi-Voice Speech Synthesis',
      status: 'ready',
      category: 'Core Voice Engine',
      readTime: '4 मिनट पढ़ें',
      subtitle:
        'अपनी स्क्रिप्ट को साफ़ करके नेचुरल इंसान जैसी आवाज़ (0.75x से 1.5x स्पीड और Silk Soft फ़िल्टर के साथ) में बदलने का पूरा तरीका।',
      overview:
        'Studio & TTS मॉड्यूल क्रिएटर्स के लिए एक दो-हिस्सों वाला वर्कस्पेस है: बाईं तरफ Script Editor में आप स्क्रिप्ट लिखते, पेस्ट करते या दूसरी भाषा में अनुवाद करते हैं; और दाईं तरफ Voice Synthesis Studio उसे मल्टी-स्पीकर या सिंगल इंसान जैसी कोमल आवाज़ में बदलता है। सारा प्रोसेस यूज़र-फ्रेंडली है—स्क्रिप्ट के गैर-ज़रुरी स्टेज नोट्स अपने-आप हट जाते हैं और आवाज़ की स्पीड व सॉफ्टनेस आपके ब्राउज़र में ही मास्टर होती है।',
      workflowSteps: [
        {
          stepNumber: '01',
          title: 'स्क्रिप्ट इनपुट और ऑटो-सफाई (Non-Spoken Marker Filter)',
          summary:
            'जब आप कोई स्क्रिप्ट पेस्ट करते हैं जिसमें [Scene 2], (Pause), या **Stage Note** जैसे टैग होते हैं, तो सिस्टम उन्हें बोलने से पहले ही साफ़ कर देता है ताकि AI केवल असली संवाद ही बोले।',
          userControl: 'Auto-Clean Toggle और Manual Clean Button',
        },
        {
          stepNumber: '02',
          title: 'कैरेक्टर और रीजनल वॉइस मैचिंग',
          summary:
            'भाषा (जैसे हिंदी, भारतीय अंग्रेज़ी, US या UK) के आधार पर उपयुक्त वॉइस और बोलने का अंदाज़ अपने-आप चुना जाता है, जिसे आप "More Voice Options" से बदल सकते हैं।',
          userControl: 'Voice Dropdown + Character Profile Selector',
        },
        {
          stepNumber: '03',
          title: 'सुरक्षित क्लाउड स्पीच जेनरेशन',
          summary:
            'लंबी स्क्रिप्ट को छोटे-छोटे हिस्सों में बाँटकर एक सुरक्षित और एनक्रिप्टेड सर्वर लेयर के ज़रिए आवाज़ में बदला जाता है। ब्राउज़र में कोई भी प्राइवेट सिस्टम क्रेडेंशियल या आंतरिक कुंजी नहीं भेजी जाती।',
          userControl: 'Generate Speech / Resume Progress Bar',
        },
        {
          stepNumber: '04',
          title: 'ऑन-डिवाइस Silk Soft मास्टरिंग और स्पीड कंट्रोल',
          summary:
            'तैयार ऑडियो पर पिच-लॉक्ड टाइम-स्ट्रेचिंग (0.75x से 1.0x के बीच भी बिना खरखराहट के) और Silk Soft फ़िल्टर (तीखापन कम और कोमल वार्मथ ज्यादा) सीधे आपके ब्राउज़र में लागू होता है।',
          userControl: 'Speed Slider (0.75x–1.5x) + Silk Soft Preset',
        },
        {
          stepNumber: '05',
          title: 'अस्थायी रिकवरी और सुरक्षित एक्सपोर्ट',
          summary:
            'पेज रीफ्रेश होने पर अधूरा काम खोए नहीं, इसके लिए ड्राफ्ट आपके ब्राउज़र में सुरक्षित रहता है (24 घंटे में स्वतः साफ़)। पूरा होने पर आप MP3, WAV या OGG फॉर्मेट में डाउनलोड कर सकते हैं।',
          userControl: 'Export Format Selector + Library Drawer',
        },
      ],
      techMatrix: [
        {
          capability: 'स्क्रिप्ट क्लीनिंग व अनुवाद',
          howItWorks: 'क्लाइंट-साइड टेक्स्ट फ़िल्टर और न्यूरल भाषा प्रोसेसिंग',
          privacyScope: 'केवल आपकी सक्रिय स्क्रिप्ट प्रोसेस होती है',
        },
        {
          capability: 'मल्टी-वॉइस स्पीच जेनरेशन',
          howItWorks: 'मैनेज्ड मल्टीमोडल स्पीच AI (सर्वर-प्रॉक्सी के माध्यम से)',
          privacyScope: 'सभी API कुंजियाँ सर्वर पर सुरक्षित रहती हैं',
        },
        {
          capability: '0.75x–1.5x धीमी/तेज़ स्पीड',
          howItWorks: 'पिच-प्रिज़र्विंग ऑन-डिवाइस वेवफॉर्म टाइम-स्ट्रेचिंग',
          privacyScope: '100% आपके डिवाइस के अंदर चलता है',
        },
        {
          capability: 'Silk Soft वोकल मास्टरिंग',
          howItWorks: 'Web Audio API (85Hz HPF, वार्मथ शेल्फ, डी-एसर व सॉफ्ट लिमिटर)',
          privacyScope: 'कोई ऑडियो बाहर अपलोड नहीं होता',
        },
        {
          capability: 'ड्राफ्ट व लाइब्रेरी सेव',
          howItWorks: 'लोकल ब्राउज़र स्टोरेज + वैकल्पिक साइन-इन क्लाउड सिंक (24h ऑटो-क्लीन)',
          privacyScope: 'हर यूज़र का डेटा पूरी तरह अलग (Private)',
        },
      ],
      quickUsageSteps: [
        'Script Editor में अपनी कहानी या वीडियो स्क्रिप्ट लिखें या पेस्ट करें—ब्रैकेट या सीन मार्कर अपने-आप हट जाएँगे।',
        'आवश्यकता हो तो भाषा चुनकर स्क्रिप्ट को अनुवाद करें या टोन सेट करें।',
        'Studio पैनल में अपना पसंदीदा कैरेक्टर/वॉइस चुनें और सॉफ्ट आवाज़ के लिए Silk Soft तथा स्पीड (जैसे 0.90x या 1.0x) सेट करें।',
        'Generate पर क्लिक करें; लंबे ऑडियो छोटे हिस्सों में बनते हैं और आप प्लेयर में तुरंत सुनकर स्पीड व फ़िल्टर एडजस्ट कर सकते हैं।',
        'संतुष्ट होने पर MP3, WAV या OGG फॉर्मेट में ऑडियो डाउनलोड करें।',
      ],
      securityBoundaries: [
        'सिस्टम की कोई भी प्राइवेट API कुंजी, बैकएंड रूट संरचना, या सर्वर कॉन्फ़िगरेशन कभी भी ब्राउज़र या पब्लिक डॉक्यूमेंट में उजागर नहीं होती।',
        'हर यूज़र की लाइब्रेरी, कस्टम वॉइस प्रोफ़ाइल और स्क्रिप्ट केवल उसी लॉग-इन अकाउंट तक सीमित रहती है।',
        'अस्थायी लोकल बैकअप और हिस्ट्री स्टोरेज को हल्का व निजी रखने के लिए 24 घंटे बाद स्वतः हट जाते हैं।',
        'ऑडियो स्पीड बदलना और Silk Soft फ़िल्टरिंग पूरी तरह आपके ब्राउज़र में होती है, जिससे कम डेटा खर्च होता है और प्राइवेसी बनी रहती है।',
      ],
    },
    {
      id: 'video-dubbing',
      number: '02',
      title: 'Video Dubbing & Timeline Sync',
      status: 'ready',
      category: 'Video Localization',
      readTime: '5 मिनट पढ़ें',
      subtitle: 'किसी भी YouTube वीडियो या MP4 फाइल को आयात करके उसकी टाइमलाइन और वक्ता के लहजे के अनुसार नई भाषा में सिंक डबिंग करना।',
      overview:
        'Video Dubbing Studio आपके वीडियो को सेकंड-दर-सेकंड विभाजित करता है, मूल वक्ता की भाषा पहिचानता है और चुने गए टारगेट भाषा में नेचुरल वॉइस ओवर सिंथेसाइज करता है। बैकग्राउंड म्यूजिक को बनाए रखते हुए केवल संवाद को साफ और डब किया जाता है।',
      workflowSteps: [
        {
          stepNumber: '01',
          title: 'वीडियो आयात और ऑटो प्री-क्लीनिंग',
          summary:
            'जब आप MP4, WebM या MOV वीडियो अपलोड करते हैं, तो सिस्टम उसका ऑडियो ट्रैक निकालकर हल्का नॉइज़ रिडक्शन (3-Mode Cleaner) चलाता है ताकि AI को संवाद साफ़ सुनाई दे।',
          userControl: 'Upload Video File + Pre-Clean Toggle',
        },
        {
          stepNumber: '02',
          title: 'सेकंड-दर-सेकंड टाइमलाइन विश्लेषण',
          summary:
            'AI वीडियो की टाइमलाइन स्कैन करके हर सीन और संवाद के शुरू/अंत का समय तय करता है, जिससे डब की गई आवाज़ वीडियो के दृश्यों के साथ बिल्कुल सटीक बैठती है।',
          userControl: 'Analyze Timeline Button + Model Selector',
        },
        {
          stepNumber: '03',
          title: 'टारगेट भाषा और वॉइस चयन',
          summary:
            'आप हिंदी, स्पेनिश, फ्रेंच या किसी भी भाषा का चयन कर सकते हैं। हर सेगमेंट के लिए अलग वॉइस या ग्लोबल वॉइस चुनी जा सकती है।',
          userControl: 'Target Language Dropdown + Voice Assign',
        },
        {
          stepNumber: '04',
          title: 'ऑडियो मिक्सिंग और वॉल्यूम डकिंग',
          summary:
            'मूल वीडियो की आवाज (Original Audio) और नए डबेड वॉइस ओवर (Dubbed Audio) का वॉल्यूम मिक्सर से अपने हिसाब से सेट किया जाता है।',
          userControl: 'Volume Sliders + Background Music Ducking',
        },
        {
          stepNumber: '05',
          title: 'सिंक्रोनस वीडियो एक्सपोर्ट',
          summary:
            'बटन दबाने पर ब्राउज़र वीडियो फ्रेम और नए डबेड ऑडियो को एक साथ सिंक करके नया MP4/WebM वीडियो रेंडर और डाउनलोड करा देता है।',
          userControl: 'Download Clean Video Button',
        },
      ],
      techMatrix: [
        {
          capability: 'टाइमलाइन सेगमेंटेशन',
          howItWorks: 'Multimodal audio/video chunk windowing + AI timestamp extraction',
          privacyScope: 'वीडियो आपके ब्राउज़र और सुरक्षित प्रॉक्सी के बीच प्रोसेस होता है',
        },
        {
          capability: 'वॉल्यूम डकिंग व मिक्सिंग',
          howItWorks: 'Web Audio gain node automation and multi-track routing',
          privacyScope: 'लोकल ब्राउज़र में रेंडर होता है',
        },
        {
          capability: 'वीडियो मक्सिंग',
          howItWorks: 'HTML5 MediaRecorder canvas stream + audio destination muxing',
          privacyScope: 'कोई स्थायी सर्वर वीडियो कॉपी नहीं रखी जाती',
        },
      ],
      quickUsageSteps: [
        'Video Dub dropdown से वीडियो अपलोड करें।',
        'टारगेट भाषा (जैसे Hindi या Original Re-Voice) और डब टोन चुनें।',
        'Analyze Timeline पर क्लिक करके संवाद और समय सारणी तैयार करें।',
        'ज़रूरत पड़ने पर किसी भी सेगमेंट का अनुवाद या वॉइस एडिट करें।',
        'Download Clean Video पर क्लिक करके सिंक किया हुआ नया वीडियो सेव करें।',
      ],
      securityBoundaries: [
        'अपलोड किए गए वीडियो केवल डबिंग सत्र के लिए अस्थायी रूप से उपयोग होते हैं और सत्र समाप्त होने पर सुरक्षित रूप से हटा दिए जाते हैं।',
        'बड़े वीडियो फाइलों के लिए क्लाइंट-साइड चंकिंग का उपयोग होता है ताकि सर्वर पर अत्यधिक लोड न पड़े।',
      ],
    },
    {
      id: 'voice-cleaner',
      number: '03',
      title: '3-Mode Voice Cleaner & Softener',
      status: 'ready',
      category: 'Audio Restoration',
      readTime: '4 मिनट पढ़ें',
      subtitle: 'किसी भी खराब ऑडियो या वीडियो रिकॉर्डिंग से पंखे का शोर, ट्रैफिक हम और माइक हिस हटाकर उसे स्टूडियो-क्वालिटी कोमल आवाज़ में बदलना।',
      overview:
        'Voice Cleaner मॉड्यूल 3 उन्नत चरणों का उपयोग करता है: (1) RNNoise ओपन-सोर्स न्यूरल AI नॉइज़ रिमूवल, (2) 85Hz रम्बल कट और 50/60Hz AC हम नॉचेस के साथ स्मूद पॉज़ गेट, और (3) Silk Soft वोकल वार्मथ मास्टरिंग। कम रैम वाले फोनों के लिए इसमें ऑटोमेटिक Zero-WASM Lite Web Audio फॉलबैक भी मौजूद है।',
      workflowSteps: [
        {
          stepNumber: '01',
          title: 'ऑडियो/वीडियो इनपुट या माइक रिकॉर्डिंग',
          summary:
            'आप कोई भी ऑडियो फाइल, वीडियो फाइल अपलोड कर सकते हैं या सीधे माइक्रोफ़ोन से अपनी आवाज़ रिकॉर्ड कर सकते हैं।',
          userControl: 'Upload Box + Record Mic Button',
        },
        {
          stepNumber: '02',
          title: 'इंजन मोड और 3-स्टेज DSP फ़िल्टरिंग',
          summary:
            'आप Auto, RNNoise AI, या Low-RAM Lite मोड चुन सकते हैं। सिस्टम बैकग्राउंड नॉइज़ को हटाकर शांत पलों में नेचुरल पोज़ गेट लागू करता है।',
          userControl: 'Engine Mode Dropdown + Strength Sliders',
        },
        {
          stepNumber: '03',
          title: 'Silk Soft ह्यूमन वार्मथ मास्टरिंग',
          summary:
            'कठोर आवृत्तियों (harsh frequencies) को कम करके और 2.2:1 कम्प्रेशन के साथ आवाज़ को बिल्कुल कान को प्रिय और प्राकृतिक बनाया जाता है।',
          userControl: 'Softener Preset Selector (Silk Soft / Compressor)',
        },
        {
          stepNumber: '04',
          title: 'Before / After तुलना',
          summary:
            'साफ़ होने के बाद आप दोनों ऑडियो को आमने-सामने प्ले करके शोर में कमी (जैसे -14 dB) और स्पष्टता की तुरंत तुलना कर सकते हैं।',
          userControl: 'Dual Audio Players (Original vs Cleaned)',
        },
        {
          stepNumber: '05',
          title: 'क्रॉस-टूल इंटीग्रेशन और एक्सपोर्ट',
          summary:
            'साफ़ किए गए ऑडियो को सीधे Studio Editor में लोड किया जा सकता है या MP3/WAV/OGG में डाउनलोड किया जा सकता है।',
          userControl: 'Open in Studio / Download Buttons',
        },
      ],
      techMatrix: [
        {
          capability: 'न्यूरल नॉइज़ रिमूवल',
          howItWorks: '@timephy/rnnoise-wasm AI model with frame VAD analysis',
          privacyScope: 'लोकल WebAssembly निष्पादन',
        },
        {
          capability: 'कम रैम (Low-RAM) लाइट मोड',
          howItWorks: 'Zero-WASM Pure Web Audio biquad filters & energy pause gating',
          privacyScope: '2GB-3GB रैम वाले फोन पर भी 100% सुचारू',
        },
        {
          capability: 'मास्टरिंग और एक्सपोर्ट',
          howItWorks: 'OfflineAudioContext rendering + WAV/MP3 encoder',
          privacyScope: 'आपके डिवाइस के अंदर सुरक्षित',
        },
      ],
      quickUsageSteps: [
        'Voice Cleaner टैब खोलें और अपनी शोर-शराबे वाली ऑडियो या वीडियो फ़ाइल अपलोड करें।',
        'इंजन मोड (Auto अनुशंसित) और नॉइज़ स्ट्रेंथ (डिफ़ॉल्ट 88%) सेट करें।',
        'Clean & Soften Voice पर क्लिक करें।',
        'Before और After प्लेयर से आवाज़ की गुणवत्ता जांचें।',
        'चाहे तो ऑडियो/वीडियो डाउनलोड करें या सीधे Studio में भेजें।',
      ],
      securityBoundaries: [
        'RNNoise WASM और Web Audio फ़िल्टरिंग पूरी तरह क्लाइंट-साइड (ब्राउज़र में) होती है, जिससे आपकी गोपनीय रिकॉर्डिंग पूरी तरह सुरक्षित रहती है।',
      ],
    },
    {
      id: 'voice-lab',
      number: '04',
      title: 'Custom Voice Design (Voice Lab)',
      status: 'ready',
      category: 'Voice Identity',
      readTime: '3 मिनट पढ़ें',
      subtitle: 'अपनी आवाज़ के छोटे सैंपल या लिखित विवरण से एक स्थायी कस्टम वॉइस प्रोफ़ाइल तैयार करना जिसका उपयोग आप स्टूडियो में कर सकें।',
      overview:
        'Voice Lab क्रिएटर्स को उनकी अनूठी आवाज़ या कस्टमाइज़्ड टोन को सहेजने की अनुमति देता है। आप माइक्रोफ़ोन से बोलकर या ऑडियो फाइल अपलोड करके सैंपल दे सकते हैं, जिसे सिस्टम साफ़ करके एक नया वॉइस प्रोफ़ाइल बना देता है।',
      workflowSteps: [
        {
          stepNumber: '01',
          title: 'सैंपल रिकॉर्डिंग या फ़ाइल अपलोड',
          summary:
            'कम से कम 10 से 30 सेकंड का साफ वॉइस सैंपल माइक से रिकॉर्ड किया जाता है या ऑडियो फाइल अपलोड की जाती है।',
          userControl: 'Record Mic / Upload Sample File',
        },
        {
          stepNumber: '02',
          title: 'ऑटो नॉइज़ क्लीनिंग',
          summary:
            'सैंपल पर 3-Mode Cleaner अपने-आप चलता है ताकि पृष्ठभूमि का शोर हट जाए और केवल शुद्ध वक्ता की आवाज़ बचे।',
          userControl: 'Enable Noise Filter Toggle',
        },
        {
          stepNumber: '03',
          title: 'वॉइस प्रोफ़ाइल नाम और आधार वॉइस चयन',
          summary:
            'अपने कस्टम वॉइस को नाम दें और बेस Google वॉइस या स्टाइल प्रॉम्प्ट सेट करें।',
          userControl: 'Voice Name Input + Base Voice Dropdown',
        },
        {
          stepNumber: '04',
          title: 'क्लाउड व लोकल सेव',
          summary:
            'साइन-इन होने पर यह वॉइस प्रोफ़ाइल आपके Firebase खाते में सुरक्षित हो जाती है ताकि आप किसी भी डिवाइस से इसका उपयोग कर सकें।',
          userControl: 'Save Custom Voice Button',
        },
      ],
      techMatrix: [
        {
          capability: 'वॉइस कैलिब्रेशन',
          howItWorks: 'Audio feature analysis + base voice mapping',
          privacyScope: 'Firebase Firestore में आपके अकाउंट से जुड़ा',
        },
        {
          capability: 'प्रोफ़ाइल सिंक',
          howItWorks: 'Cloud Firestore document storage',
          privacyScope: 'केवल आपके द्वारा प्रबंधित',
        },
      ],
      quickUsageSteps: [
        'Voice Lab टैब पर जाएँ।',
        'अपनी आवाज़ का सैंपल रिकॉर्ड करें या अपलोड करें।',
        'प्रोफ़ाइल को नाम दें (जैसे "My Podcast Voice") और सेव करें।',
        'अब Studio & TTS में Voice चयन के दौरान आपका कस्टम वॉइस उपलब्ध होगा।',
      ],
      securityBoundaries: [
        'आपके कस्टम वॉइस प्रोफ़ाइल और बायोमेट्रिक डेटा केवल आपके निजी अकाउंट तक सीमित रहते हैं और किसी तीसरे पक्ष के साथ साझा नहीं किए जाते।',
      ],
    },
    {
      id: 'live-copilot',
      number: '05',
      title: 'Live Voice Co-Pilot',
      status: 'ready',
      category: 'Real-Time Assistant',
      readTime: '3 मिनट पढ़ें',
      subtitle: 'Gemini लाइव वॉयस तकनीक के साथ अपनी स्क्रिप्ट पर रीयल-टाइम चर्चा और अभ्यास करने की सुविधा।',
      overview:
        'Live Voice Co-Pilot एक वास्तविक समय (real-time) का वॉइस असिस्टेंट है जो आपकी वर्तमान स्क्रिप्ट को समझता है। आप माइक पर बोलकर स्क्रिप्ट सुधारने, आवाज़ के उतार-चढ़ाव पर सुझाव लेने या पॉडकास्ट की तरह रिहर्सल करने के लिए बात कर सकते हैं।',
      workflowSteps: [
        {
          stepNumber: '01',
          title: 'माइक्रोफ़ोन और सेशन प्रारंभ',
          summary:
            'जब आप Live Co-Pilot टैब खोलकर कनेक्ट करते हैं, तो ब्राउज़र सुरक्षित रूप से आपके माइक की अनुमति मांगता है।',
          userControl: 'Start Live Session Button',
        },
        {
          stepNumber: '02',
          title: 'रियल-टाइम वॉइस एक्सचेंज',
          summary:
            'कम विलंबता (low-latency) के साथ AI तुरंत आपकी बात सुनता है और प्राकृतिक आवाज़ में जवाब देता है।',
          userControl: 'Voice Conversation Interface',
        },
        {
          stepNumber: '03',
          title: 'स्क्रिप्ट संदर्भ (Context)',
          summary:
            'को-पायलट आपकी मौजूदा स्क्रिप्ट के पाठ को ध्यान में रखता है, जिससे सलाह बिल्कुल प्रासंगिक होती है।',
          userControl: 'Automatic Script State Sync',
        },
      ],
      techMatrix: [
        {
          capability: 'रियल-टाइम ऑडियो स्ट्रीमिंग',
          howItWorks: 'Gemini Multimodal Live WebSocket / WebRTC audio bridge',
          privacyScope: 'सत्र के दौरान ही संचालित',
        },
      ],
      quickUsageSteps: [
        'Script Editor में अपनी स्क्रिप्ट तैयार रखें।',
        'Live Co-Pilot टैब पर क्लिक करें।',
        'Connect / Start Session दबाकर बोलें और AI से चर्चा करें।',
      ],
      securityBoundaries: [
        'माइक्रोफ़ोन का उपयोग केवल तभी होता है जब सत्र सक्रिय होता है और सत्र बंद होते ही माइक स्ट्रीम पूरी तरह बंद कर दी जाती है।',
      ],
    },
    {
      id: 'security-privacy',
      number: '06',
      title: 'Platform Safety, Storage & Privacy',
      status: 'ready',
      category: 'Trust & Security',
      readTime: '4 मिनट पढ़ें',
      subtitle: 'डेटा सुरक्षा, 24-घंटे की स्वतः सफाई नीति और सुरक्षित आर्किटेक्चर की विस्तृत जानकारी।',
      overview:
        'VoxTube Studio सुरक्षा को सर्वोपरि रखता है। सभी संवेदनशील API कुंजियाँ सर्वर-साइड एन्विरोनमेंट सीक्रेट्स में सुरक्षित हैं, ब्राउज़र में कभी एक्सपोज़ नहीं होतीं। उपयोगकर्ता डेटा 24 घंटे के बाद स्वतः रीसायकल होता है और हर अकाउंट पूरी तरह изоли्रेटेड रहता है।',
      workflowSteps: [
        {
          stepNumber: '01',
          title: 'सर्वर-साइड सीक्रेट्स सुरक्षा',
          summary:
            'सारे AI मॉडल कॉल्स सुरक्षित बैकएंड प्रॉक्सी के माध्यम से होते हैं। ब्राउज़र में कोई भी सीक्रेट की नहीं होती।',
          userControl: 'Automatic Backend Routing',
        },
        {
          stepNumber: '02',
          title: '24-घंटे ऑटो-एक्सपायरी (TTL Policy)',
          summary:
            'लोकल और क्लाउड लाइब्रेरी में सहेजे गए रिकॉर्ड 24 घंटे के बाद स्वतः समाप्त हो जाते हैं, जिससे डिस्क स्पेस और प्राइवेसी सुरक्षित रहती है।',
          userControl: 'Automatic Background Expiry Sweep',
        },
        {
          stepNumber: '03',
          title: 'खाता अलगाव (Account Isolation)',
          summary:
            'Firebase Authentication और Firestore सुरक्षा नियमों (Security Rules) द्वारा यह सुनिश्चित किया जाता है कि यूज़र A कभी भी यूज़र B का डेटा न देख सके।',
          userControl: 'Google Sign-In / Secure Auth',
        },
      ],
      techMatrix: [
        {
          capability: 'ऑथेंटिकेशन व डेटा सुरक्षा',
          howItWorks: 'Firebase Auth + Firestore Security Rules + Backend Proxy',
          privacyScope: 'Enterprise-grade cloud security',
        },
        {
          capability: 'लोकल स्टोरेज प्राइवेसी',
          howItWorks: 'Encrypted IndexedDB & LocalStorage with TTL sweeps',
          privacyScope: '100% यूज़र नियंत्रित',
        },
      ],
      quickUsageSteps: [
        'Google Sign-In से लॉगिन करके अपने क्लाउड डेटा को सुरक्षित रखें।',
        'Settings स्क्रीन से कनेक्शन और मॉडल स्टेटस की जाँच करें।',
        'किसी भी समय अपनी लाइब्रेरी से पुरानी फ़ाइलें मैन्युअली डिलीट कर सकते हैं।',
      ],
      securityBoundaries: [
        'किसी भी आंतरिक सर्वर कुंजी, डेटाबेस यूआरएल या गुप्त टोकन को दस्तावेज़ या कोड में हार्डकोड नहीं किया जाता।',
      ],
    },
  ],
  en: [
    {
      id: 'studio-tts',
      number: '01',
      title: 'Studio & Multi-Voice Speech Synthesis',
      status: 'ready',
      category: 'Core Voice Engine',
      readTime: '4 min read',
      subtitle:
        'How your written script is cleaned, matched to regional voices, synthesized safely, and softened on your device at 0.75x–1.5x speed.',
      overview:
        'The Studio & TTS workspace pairs two synchronized panels: the Script Editor on the left handles drafting, translation, and automatic removal of non-spoken cues, while the Voice Synthesis Studio on the right transforms that text into natural, expressive human speech. Audio shaping, smooth slowing, and format export happen locally inside your browser for low latency and strong privacy.',
      workflowSteps: [
        {
          stepNumber: '01',
          title: 'Script Input & Non-Spoken Cue Sanitization',
          summary:
            'Pasted scripts containing brackets like [Scene 2], (pause), or markdown formatting are automatically cleaned before synthesis so the voice reads only genuine dialogue.',
          userControl: 'Auto-Clean Toggle & One-Click Clean Action',
        },
        {
          stepNumber: '02',
          title: 'Regional Character & Tone Matching',
          summary:
            'Voices and speaking styles adapt to the language and character profile you select (such as Hindi, Indian English, or US conversational styles), with expanded choices tucked neatly under More Voice Options.',
          userControl: 'Character Preset + Voice Selector',
        },
        {
          stepNumber: '03',
          title: 'Protected Server-Proxied Speech Generation',
          summary:
            'Long scripts are split cleanly at natural sentence boundaries and processed through an encrypted server gateway. No service keys or internal system credentials ever reach the browser.',
          userControl: 'Generate Speech & Live Chunk Progress',
        },
        {
          stepNumber: '04',
          title: 'On-Device Silk Soft Mastering & Speed Control',
          summary:
            'Pitch-locked time stretching lets you listen and export smoothly between 0.75x and 1.0x without pitch distortion, paired with Silk Soft EQ warmth and de-essing directly in your browser.',
          userControl: 'Speed Control (0.75x–1.5x) & Silk Soft Preset',
        },
        {
          stepNumber: '05',
          title: '24-Hour Recovery & Multi-Format Export',
          summary:
            'Active drafts and audio sessions cache locally so accidental refreshes never lose long projects, and automatically expire after 24 hours. Finished audio exports cleanly to MP3, WAV, or OGG.',
          userControl: 'Format Picker & Creator Library Drawer',
        },
      ],
      techMatrix: [
        {
          capability: 'Script Cleaning & Translation',
          howItWorks: 'Client-side cue parser + neural language refinement',
          privacyScope: 'Processes only your active script text',
        },
        {
          capability: 'Multi-Voice Speech AI',
          howItWorks: 'Managed multimodal speech generation via protected server gateway',
          privacyScope: 'All service credentials remain strictly server-side',
        },
        {
          capability: '0.75x–1.5x Smooth Pacing',
          howItWorks: 'Pitch-locked waveform time-stretching inside the browser',
          privacyScope: 'Runs 100% locally on your device',
        },
        {
          capability: 'Silk Soft Human Mastering',
          howItWorks: 'Web Audio filter chain (85Hz rumble cut, warmth shelf, de-esser & soft ceiling)',
          privacyScope: 'Audio never leaves your device during mastering',
        },
        {
          capability: 'Session Recovery & Library',
          howItWorks: 'Browser storage + optional signed-in user sync with 24-hour auto-expiry',
          privacyScope: 'Strictly isolated per authenticated account',
        },
      ],
      quickUsageSteps: [
        'Write or paste your script into the Script Editor; scene notes and non-spoken markers are automatically filtered.',
        'Optionally translate your script into a target language or select your preferred pacing tone.',
        'Choose a character profile or voice in the Synthesis Studio, and select Silk Soft with 0.90x–1.0x speed for calm human warmth.',
        'Click Generate. Long scripts build progressively so you can preview immediately and fine-tune playback speed.',
        'Export the mastered voiceover directly as MP3, WAV, or OGG.',
      ],
      securityBoundaries: [
        'No private API credentials, internal backend paths, key rotation logic, or server configuration details are exposed in the public UI or documentation.',
        'User-saved libraries, custom voices, and cloud backups are strictly scoped to the signed-in owner.',
        'Temporary browser recovery caches automatically expire after 24 hours to minimize stale local data.',
        'Post-processing filters and audio format exports execute entirely inside the user browser sandbox.',
      ],
    },
    {
      id: 'video-dubbing',
      number: '02',
      title: 'Video Dubbing & Timeline Sync',
      status: 'ready',
      category: 'Video Localization',
      readTime: '5 min read',
      subtitle: 'Importing any YouTube video or MP4 file to synchronize timeline dialogue and speaker tone into a new target language.',
      overview:
        'Video Dubbing Studio splits your video into precise second-by-second windows, detects original source language, and synthesizes natural voiceovers in your target language while preserving background ambient audio balance.',
      workflowSteps: [
        {
          stepNumber: '01',
          title: 'Video Ingestion & Pre-Cleaning',
          summary:
            'Uploaded MP4, WebM, or MOV files have their audio tracks isolated and passed through a lightweight noise filter so dialogue is crystal clear for AI analysis.',
          userControl: 'Upload Video File + Pre-Clean Toggle',
        },
        {
          stepNumber: '02',
          title: 'Second-by-Second Timeline Analysis',
          summary:
            'AI scans the video timeline to determine exact start and end timestamps for every sentence, ensuring dubbed speech matches visual pacing.',
          userControl: 'Analyze Timeline Button + Model Selector',
        },
        {
          stepNumber: '03',
          title: 'Target Language & Voice Assignment',
          summary:
            'Choose your destination language (Hindi, Spanish, French, etc.) and assign expressive character voices per segment or globally.',
          userControl: 'Target Language Dropdown + Voice Assign',
        },
        {
          stepNumber: '04',
          title: 'Audio Mixing & Ducking',
          summary:
            'Adjust original track volume versus new dubbed voiceovers using the built-in mixer.',
          userControl: 'Volume Sliders + Background Ducking',
        },
        {
          stepNumber: '05',
          title: 'Synchronous Video Export',
          summary:
            'Render and download your newly synchronized MP4/WebM video directly from the browser.',
          userControl: 'Download Clean Video Button',
        },
      ],
      techMatrix: [
        {
          capability: 'Timeline Segmentation',
          howItWorks: 'Multimodal audio/video chunk windowing + AI timestamp extraction',
          privacyScope: 'Processed securely via protected gateway',
        },
        {
          capability: 'Mixing & Ducking',
          howItWorks: 'Web Audio gain automation and multi-track routing',
          privacyScope: 'Rendered locally in browser',
        },
        {
          capability: 'Video Muxing',
          howItWorks: 'HTML5 MediaRecorder canvas stream + audio destination muxing',
          privacyScope: 'No raw server-side video retention',
        },
      ],
      quickUsageSteps: [
        'Upload your video in the Video Dub tab.',
        'Select your target language and tone style.',
        'Click Analyze Timeline to generate the translated subtitle segments.',
        'Review or edit any sentence translation.',
        'Click Download Clean Video to export the synchronized result.',
      ],
      securityBoundaries: [
        'Uploaded video streams are used strictly for the active dubbing session and securely purged afterward.',
      ],
    },
    {
      id: 'voice-cleaner',
      number: '03',
      title: '3-Mode Voice Cleaner & Softener',
      status: 'ready',
      category: 'Audio Restoration',
      readTime: '4 min read',
      subtitle: 'Eliminating fan hum, traffic rumble, and mic hiss while mastering raw recordings into warm, studio-soft human speech.',
      overview:
        'The Voice Cleaner combines 3 advanced restoration stages: (1) RNNoise open-source neural suppression, (2) 85Hz rumble high-pass, 50/60Hz AC hum notches, and smooth pause gating, and (3) Silk Soft warmth mastering. Includes automatic Low-RAM Lite fallback for budget mobile phones.',
      workflowSteps: [
        {
          stepNumber: '01',
          title: 'Audio/Video Input or Mic Capture',
          summary:
            'Upload any audio or video file, or record raw voice directly from your microphone.',
          userControl: 'Upload Drop Zone + Record Mic Button',
        },
        {
          stepNumber: '02',
          title: 'Engine Mode & 3-Stage DSP Filtering',
          summary:
            'Choose Auto, RNNoise AI, or Low-RAM Lite mode to strip background noise while keeping speech contours crisp.',
          userControl: 'Engine Mode Selector + Strength Sliders',
        },
        {
          stepNumber: '03',
          title: 'Silk Soft Human Warmth Mastering',
          summary:
            'Tames harsh frequencies and applies 2.2:1 compression for a velvety, natural broadcast sound.',
          userControl: 'Softener Preset Selector',
        },
        {
          stepNumber: '04',
          title: 'Before / After Comparison',
          summary:
            'Instantly preview original versus cleaned audio to verify noise floor reduction (e.g., -14 dB).',
          userControl: 'Dual Audio Players',
        },
        {
          stepNumber: '05',
          title: 'Cross-Tool Export & Sending',
          summary:
            'Load cleaned audio directly into the Studio Monitor or export as MP3, WAV, or OGG.',
          userControl: 'Open in Studio / Download Buttons',
        },
      ],
      techMatrix: [
        {
          capability: 'Neural Noise Suppression',
          howItWorks: '@timephy/rnnoise-wasm AI model with frame VAD analysis',
          privacyScope: 'Local WebAssembly execution',
        },
        {
          capability: 'Low-RAM Lite Mode',
          howItWorks: 'Zero-WASM Pure Web Audio biquad filters & energy pause gating',
          privacyScope: '100% reliable on 2GB-3GB mobile devices',
        },
      ],
      quickUsageSteps: [
        'Open the Voice Cleaner tab and drop your noisy recording.',
        'Select your preferred engine mode (Auto recommended) and strength.',
        'Click Clean & Soften Voice Now.',
        'Compare Before and After audio playback.',
        'Download the mastered file or send it to Studio.',
      ],
      securityBoundaries: [
        'RNNoise WASM and Web Audio filter chains execute entirely client-side, ensuring complete recording privacy.',
      ],
    },
    {
      id: 'voice-lab',
      number: '04',
      title: 'Custom Voice Design (Voice Lab)',
      status: 'ready',
      category: 'Voice Identity',
      readTime: '3 min read',
      subtitle: 'Creating reusable custom vocal personas from clean voice samples or style descriptions.',
      overview:
        'Voice Lab allows creators to save and reuse their unique vocal tone or style profile across the application by recording or uploading a clean voice sample.',
      workflowSteps: [
        {
          stepNumber: '01',
          title: 'Sample Recording or Upload',
          summary:
            'Capture 10 to 30 seconds of clear speech via microphone or upload an existing audio file.',
          userControl: 'Record Mic / Upload Sample File',
        },
        {
          stepNumber: '02',
          title: 'Automatic Noise Filtering',
          summary:
            'Applies the 3-Mode Cleaner instantly to strip background room noise from the reference sample.',
          userControl: 'Enable Noise Filter Toggle',
        },
        {
          stepNumber: '03',
          title: 'Profile Naming & Base Mapping',
          summary:
            'Name your custom voice and assign a base Gemini voice style for optimal synthesis mapping.',
          userControl: 'Voice Name Input + Base Voice Dropdown',
        },
        {
          stepNumber: '04',
          title: 'Cloud & Local Sync',
          summary:
            'Saves your custom voice profile securely to Firebase Firestore when signed in for cross-device access.',
          userControl: 'Save Custom Voice Button',
        },
      ],
      techMatrix: [
        {
          capability: 'Voice Calibration',
          howItWorks: 'Audio feature analysis + base voice mapping',
          privacyScope: 'Secured in user Firestore document store',
        },
      ],
      quickUsageSteps: [
        'Navigate to the Voice Lab tab.',
        'Record or upload your voice reference sample.',
        'Name your custom voice and save.',
        'Your custom voice is now instantly available in Studio & TTS.',
      ],
      securityBoundaries: [
        'Custom voice profiles remain strictly private to your authenticated user account.',
      ],
    },
    {
      id: 'live-copilot',
      number: '05',
      title: 'Live Voice Co-Pilot',
      status: 'ready',
      category: 'Real-Time Assistant',
      readTime: '3 min read',
      subtitle: 'Real-time spoken rehearsal and interactive script coaching with Gemini Live AI.',
      overview:
        'Live Voice Co-Pilot is a real-time voice assistant aware of your active script. Speak directly into your microphone to brainstorm edits, rehearse delivery pacing, or review pacing in real time.',
      workflowSteps: [
        {
          stepNumber: '01',
          title: 'Microphone & Session Initialization',
          summary:
            'Connecting to the Live Co-Pilot requests browser microphone permissions securely.',
          userControl: 'Start Live Session Button',
        },
        {
          stepNumber: '02',
          title: 'Real-Time Voice Exchange',
          summary:
            'Low-latency bidirectional audio streaming enables natural spoken conversation with the AI.',
          userControl: 'Voice Conversation Interface',
        },
        {
          stepNumber: '03',
          title: 'Active Script Context',
          summary:
            'The assistant maintains awareness of your open script text for highly relevant feedback.',
          userControl: 'Automatic Script State Sync',
        },
      ],
      techMatrix: [
        {
          capability: 'Real-Time Audio Streaming',
          howItWorks: 'Gemini Multimodal Live WebSocket / WebRTC audio bridge',
          privacyScope: 'Session-bound real-time processing',
        },
      ],
      quickUsageSteps: [
        'Keep your script open in the Script Editor.',
        'Open the Live Co-Pilot tab.',
        'Click Connect and speak naturally with the assistant.',
      ],
      securityBoundaries: [
        'Microphone streams are active exclusively during active sessions and terminated immediately upon disconnect.',
      ],
    },
    {
      id: 'security-privacy',
      number: '06',
      title: 'Platform Safety, Storage & Privacy',
      status: 'ready',
      category: 'Trust & Security',
      readTime: '4 min read',
      subtitle: 'Account isolation, 24-hour auto-cleanup, and server-side credential protection.',
      overview:
        'VoxTube Studio prioritizes security at every layer. All sensitive API credentials reside safely in server-side environment secrets and are never exposed to the browser. User data automatically recycles after 24 hours, and accounts remain strictly isolated.',
      workflowSteps: [
        {
          stepNumber: '01',
          title: 'Server-Side Secrets Protection',
          summary:
            'All AI model interactions occur through protected backend proxy routes. No API keys exist in client code.',
          userControl: 'Automatic Backend Routing',
        },
        {
          stepNumber: '02',
          title: '24-Hour Auto-Expiry TTL Policy',
          summary:
            'Saved local and cloud records automatically expire after 24 hours to preserve storage and protect privacy.',
          userControl: 'Automatic Background Expiry Sweep',
        },
        {
          stepNumber: '03',
          title: 'Strict Account Isolation',
          summary:
            'Firebase Authentication and Firestore security rules guarantee complete data separation between users.',
          userControl: 'Google Sign-In / Secure Auth',
        },
      ],
      techMatrix: [
        {
          capability: 'Authentication & Data Protection',
          howItWorks: 'Firebase Auth + Firestore Security Rules + Backend Proxy',
          privacyScope: 'Enterprise-grade cloud security',
        },
        {
          capability: 'Local Storage Privacy',
          howItWorks: 'Encrypted IndexedDB & LocalStorage with TTL sweeps',
          privacyScope: '100% user-controlled',
        },
      ],
      quickUsageSteps: [
        'Sign in with Google to secure your cross-device creator library.',
        'Check system connection status from the Settings screen.',
        'Manually delete items from your library drawer at any time.',
      ],
      securityBoundaries: [
        'No private backend endpoints, database credentials, or secret tokens are ever exposed in public code or documentation.',
      ],
    },
  ],
};

export function buildChapterMarkdown(chapter: DocSection, lang: DocLang): string {
  const lines: string[] = [
    `# ${chapter.number}. ${chapter.title}`,
    ``,
    `${chapter.category} · ${chapter.readTime}`,
    ``,
    `> ${chapter.subtitle}`,
    ``,
    `## ${lang === 'hi' ? 'परिचय (Overview)' : 'Overview'}`,
    ``,
    chapter.overview,
    ``,
  ];

  if (chapter.workflowSteps.length > 0) {
    lines.push(`## ${lang === 'hi' ? 'सिस्टम कैसे काम करता है (How It Works)' : 'How It Works'}`);
    lines.push('');
    for (const s of chapter.workflowSteps) {
      lines.push(`### ${s.stepNumber}. ${s.title}`);
      lines.push(s.summary);
      lines.push(`- **${lang === 'hi' ? 'यूज़र कंट्रोल' : 'User Control'}:** ${s.userControl}`);
      lines.push('');
    }
  }

  if (chapter.techMatrix.length > 0) {
    lines.push(`## ${lang === 'hi' ? 'तकनीकी संरचना (Technology & Privacy Summary)' : 'Technology & Privacy Summary'}`);
    lines.push('');
    lines.push(
      lang === 'hi'
        ? '| क्षमता | कार्यप्रणाली | सुरक्षा व प्राइवेसी दायरा |'
        : '| Capability | How It Works | Security & Privacy Scope |'
    );
    lines.push('| :--- | :--- | :--- |');
    for (const row of chapter.techMatrix) {
      lines.push(`| ${row.capability} | ${row.howItWorks} | ${row.privacyScope} |`);
    }
    lines.push('');
  }

  if (chapter.quickUsageSteps.length > 0) {
    lines.push(`## ${lang === 'hi' ? 'उपयोग करने का तरीका (Step-by-Step Guide)' : 'Step-by-Step User Guide'}`);
    lines.push('');
    chapter.quickUsageSteps.forEach((step, idx) => {
      lines.push(`${idx + 1}. ${step}`);
    });
    lines.push('');
  }

  if (chapter.securityBoundaries.length > 0) {
    lines.push(`## ${lang === 'hi' ? 'सुरक्षा और गोपनीयता नियम (Security & Privacy Boundaries)' : 'Security & Privacy Boundaries'}`);
    lines.push('');
    for (const item of chapter.securityBoundaries) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
