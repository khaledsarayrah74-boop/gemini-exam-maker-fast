/**
 * صانع امتحانات Google Forms بالذكاء الاصطناعي (Gemini / Google AI Ultra)
 * -------------------------------------------------------------------
 * الخلفية البرمجية (Google Apps Script - Code.gs)
 *
 * المزايا:
 * - توليد امتحانات منظّمة (JSON) عبر Gemini API بموديلات Google AI Ultra
 *   (gemini-4-carbon, gemini-4-neon, gemini-4-hydrogen) بالإضافة إلى الموديلات الاقتصادية (gemini-3.8-flash, gemini-3.5-flash-lite).
 * - إنشاء نموذج Google Forms حقيقي في وضع الاختبار (Quiz) مع:
 *   * الدرجات (Points) وتحديد الإجابة الصحيحة والتغذية الراجعة (Feedback).
 *   * دعم أنواع الأسئلة: اختيار من متعدد، صح أو خطأ، مربعات اختيار، إجابة قصيرة.
 *   * خيار إنشاء ورقة Google Sheets لحفظ الإجابات تلقائياً (اختياري).
 *   * إرجاع رابط الطالب المباشر + رابط التعديل + رابط مختصر مباشرة داخل التطبيق.
 * - حفظ مفتاح Gemini API بأمان على خوادم Google (PropertiesService) دون كشفه في المتصفح.
 * - سجل الامتحانات المنشأة للرجوع إليها ونسخ روابطها في أي وقت.
 */

var ALLOWED_MODELS = {
  'gemini-4-carbon': {
    label: 'Gemini 4 Carbon (الأقوى — AI Ultra)',
    tier: 'paid',
    note: 'أفضل جودة وأعلى دقة في الصياغة العلمية والتحليلية (يتطلب مفتاح API مدفوع / رصيد Google AI Ultra).'
  },
  'gemini-4-neon': {
    label: 'Gemini 4 Neon (متوازن وسريع — AI Ultra / Pro)',
    tier: 'paid',
    note: 'توازن ممتاز بين السرعة وجودة الأسئلة (يتطلب مفتاح API مدفوع / رصيد AI Pro أو Ultra).'
  },
  'gemini-4-hydrogen': {
    label: 'Gemini 4 Hydrogen (سريع ومستقر)',
    tier: 'standard',
    note: 'ترقية حديثة وسريعة مناسبة لمعظم الاختبارات.'
  },
  'gemini-3.8-flash': {
    label: 'Gemini 3.8 Flash (مجاني / اقتصادي)',
    tier: 'free',
    note: 'مثالي للإنشاء السريع والاستخدام اليومي مع حصة مجانية في AI Studio.'
  },
  'gemini-3.5-flash-lite': {
    label: 'Gemini 3.5 Flash-Lite (الأسرع والأقل تكلفة)',
    tier: 'free',
    note: 'ممتاز للامتحانات الطويلة والإنشاء الفوري.'
  }
};

var DEFAULT_MODEL = 'gemini-4-neon';
var HISTORY_KEY = 'EXAM_HISTORY_V1';
var API_KEY_PROP = 'GEMINI_API_KEY';
var MAX_HISTORY = 30;

/**
 * نقطة الدخول لتطبيق الويب (Web App)
 */
function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('صانع امتحانات Google Forms | Gemini AI Ultra')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * نقطة استقبال JSON اختيارية من تطبيق Android APK لإنشاء نموذج Google Form مباشرة
 */
function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.action === 'createForm' && body.exam) {
      var record = createGoogleFormQuiz(body.exam, body.settings || {});
      return ContentService.createTextOutput(JSON.stringify({ ok: true, result: record }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'طلب غير مدعوم.' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err.message || String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * إرجاع حالة الإعدادات والموديلات المتاحة
 */
function getAppBootstrap() {
  var props = PropertiesService.getUserProperties();
  var apiKey = props.getProperty(API_KEY_PROP) || '';
  var savedModel = props.getProperty('DEFAULT_MODEL') || DEFAULT_MODEL;
  if (!ALLOWED_MODELS[savedModel]) {
    savedModel = DEFAULT_MODEL;
  }

  return {
    hasApiKey: apiKey.trim().length > 0,
    maskedKey: maskApiKey_(apiKey),
    defaultModel: savedModel,
    models: ALLOWED_MODELS,
    history: getExamHistory()
  };
}

/**
 * حفظ مفتاح Gemini API بشكل آمن في خصائص المستخدم (الخادم فقط)
 */
function saveApiKey(apiKey, defaultModel) {
  var clean = String(apiKey || '').trim();
  var props = PropertiesService.getUserProperties();

  if (clean) {
    if (clean.length < 16) {
      throw new Error('مفتاح Gemini API يبدو قصيراً جداً. تأكد من نسخه كاملاً من Google AI Studio.');
    }
    props.setProperty(API_KEY_PROP, clean);
  }

  if (defaultModel && ALLOWED_MODELS[defaultModel]) {
    props.setProperty('DEFAULT_MODEL', defaultModel);
  }

  var stored = props.getProperty(API_KEY_PROP) || '';
  return {
    ok: true,
    hasApiKey: stored.length > 0,
    maskedKey: maskApiKey_(stored),
    defaultModel: props.getProperty('DEFAULT_MODEL') || DEFAULT_MODEL
  };
}

/**
 * حذف مفتاح API المحفوظ
 */
function clearApiKey() {
  PropertiesService.getUserProperties().deleteProperty(API_KEY_PROP);
  return { ok: true, hasApiKey: false, maskedKey: '' };
}

/**
 * اختبار الاتصال بموديل Gemini المختار
 */
function testGeminiConnection(modelId) {
  var apiKey = getRequiredApiKey_();
  var model = ALLOWED_MODELS[modelId] ? modelId : DEFAULT_MODEL;

  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(model) + ':generateContent';

  var payload = {
    contents: [{
      parts: [{ text: 'أجب بكلمة واحدة فقط: جاهز' }]
    }],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 32
    }
  };

  var data = callGeminiApi_(url, apiKey, payload);
  var reply = extractTextFromGeminiResponse_(data).trim();

  return {
    ok: true,
    model: model,
    reply: reply || 'تم الاتصال بنجاح!'
  };
}

/**
 * توليد أسئلة الامتحان عبر Gemini API بصيغة JSON منظّمة ومضبوطة
 */
function generateExamWithGemini(options) {
  options = options || {};
  var apiKey = getRequiredApiKey_();

  var topic = String(options.topic || '').trim();
  var sourceText = String(options.sourceText || '').trim();
  if (!topic && !sourceText) {
    throw new Error('الرجاء إدخال عنوان أو موضوع الامتحان، أو لصق نص الدرس/المحتوى الدراسي.');
  }

  var model = ALLOWED_MODELS[options.model] ? options.model : DEFAULT_MODEL;
  var count = Math.max(1, Math.min(40, Number(options.questionCount) || 10));
  var difficulty = String(options.difficulty || 'متوسط');
  var language = String(options.language || 'العربية');
  var gradeLevel = String(options.gradeLevel || 'عام').trim();
  var questionTypes = Array.isArray(options.questionTypes) && options.questionTypes.length > 0
    ? options.questionTypes
    : ['MULTIPLE_CHOICE'];
  var pointsPerQuestion = Math.max(1, Math.min(100, Number(options.pointsPerQuestion) || 2));

  var typeLabelsMap = {
    'MULTIPLE_CHOICE': 'اختيار من متعدد (4 خيارات بالضبط، إجابة صحيحة واحدة فقط)',
    'TRUE_FALSE': 'صح أو خطأ (خياران بالضبط: ["صح", "خطأ"] أو ["True", "False"] حسب اللغة)',
    'CHECKBOX': 'مربعات اختيار متعددة (4 خيارات، قد تكون هناك إجابة أو إجابتان صحيحتان)',
    'SHORT_ANSWER': 'إجابة قصيرة (يصححها المعلم يدوياً مع توفير إجابة نموذجية في modelAnswer)'
  };

  var requestedTypesText = questionTypes
    .filter(function(t) { return !!typeLabelsMap[t]; })
    .map(function(t) { return '- ' + t + ': ' + typeLabelsMap[t]; })
    .join('\n');

  var systemInstruction = [
    'أنت خبير تربوي متخصص في تصميم الامتحانات الاحترافية عالية الجودة.',
    'مهمتك توليد امتحان متكامل بصيغة JSON صارمة فقط وفق المخطط المطلوب.',
    'القواعد الصارمة:',
    '1. كل سؤال يجب أن يكون واضحاً ودقيقاً وخالياً من الغموض أو الأخطاء العلمية أو اللغوية.',
    '2. للأسئلة من نوع MULTIPLE_CHOICE: ضع 4 خيارات بالضبط في options، وضع رقم الإجابة الصحيحة (0 إلى 3) في correctIndices كـ array يحتوي عنصراً واحداً.',
    '3. للأسئلة من نوع TRUE_FALSE: ضع خيارين بالضبط في options (مثلاً ["صح", "خطأ"] أو ["True", "False"])، وضع رقم الإجابة الصحيحة (0 أو 1) في correctIndices كـ array يحتوي عنصراً واحداً.',
    '4. للأسئلة من نوع CHECKBOX: ضع 4 خيارات بالضبط في options، وضع أرقام جميع الإجابات الصحيحة (0 إلى 3) في correctIndices (على الأقل إجابة واحدة).',
    '5. للأسئلة من نوع SHORT_ANSWER: اجعل options مصفوفة فارغة [] و correctIndices مصفوفة فارغة [] واكتب الإجابة النموذجية المختصرة في modelAnswer.',
    '6. أضف شرحاً تعليمياً موجزاً ودقيقاً في explanation لكل سؤال ليظهر كـ Feedback.',
    '7. التزم بلغة الامتحان المطلوبة، وتجنب تكرار نفس الفكرة في أكثر من سؤال.',
    '8. لا تضف ترقيماً يدوياً داخل نص السؤال (مثل "1-") لأن Google Forms يرتب الأسئلة تلقائياً.'
  ].join('\n');

  var promptLines = [
    'أنشئ امتحاناً وفق المواصفات التالية:',
    '- لغة الامتحان: ' + language,
    '- موضوع الامتحان: ' + (topic || 'مقتبس من النص المرفق'),
    '- المرحلة الدراسية / المستوى: ' + (gradeLevel || 'عام'),
    '- مستوى الصعوبة: ' + difficulty,
    '- عدد الأسئلة المطلوب بالضبط: ' + count,
    '- الدرجة الافتراضية لكل سؤال: ' + pointsPerQuestion,
    '- أنواع الأسئلة المسموح بها (نوّع بينها بتوازن):',
    requestedTypesText
  ];

  if (sourceText) {
    promptLines.push('', '--- النص أو المنهج المرجعي (اعتمد عليه كمصدر رئيسي للأسئلة) ---', sourceText.substring(0, 30000));
  }

  var responseSchema = {
    type: 'OBJECT',
    properties: {
      title: { type: 'STRING' },
      description: { type: 'STRING' },
      questions: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            type: {
              type: 'STRING',
              enum: ['MULTIPLE_CHOICE', 'TRUE_FALSE', 'CHECKBOX', 'SHORT_ANSWER']
            },
            question: { type: 'STRING' },
            options: {
              type: 'ARRAY',
              items: { type: 'STRING' }
            },
            correctIndices: {
              type: 'ARRAY',
              items: { type: 'INTEGER' }
            },
            modelAnswer: { type: 'STRING' },
            explanation: { type: 'STRING' },
            points: { type: 'INTEGER' }
          },
          required: ['type', 'question', 'options', 'correctIndices', 'explanation', 'points']
        }
      }
    },
    required: ['title', 'description', 'questions']
  };

  var payload = {
    systemInstruction: {
      parts: [{ text: systemInstruction }]
    },
    contents: [{
      role: 'user',
      parts: [{ text: promptLines.join('\n') }]
    }],
    generationConfig: {
      temperature: 0.4,
      responseMimeType: 'application/json',
      responseSchema: responseSchema
    }
  };

  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(model) + ':generateContent';

  var apiResult = callGeminiApi_(url, apiKey, payload);
  var rawText = extractTextFromGeminiResponse_(apiResult);

  var parsed;
  try {
    parsed = JSON.parse(stripCodeFences_(rawText));
  } catch (e) {
    throw new Error('تعذر قراءة مخرجات الذكاء الاصطناعي كـ JSON. جرّب إعادة التوليد أو اختيار موديل آخر. التفاصيل: ' + e.message);
  }

  var normalized = normalizeExamObject_(parsed, topic, pointsPerQuestion, language);
  normalized.model = model;
  normalized.generatedAt = new Date().toISOString();
  return normalized;
}

/**
 * إنشاء نموذج Google Forms حقيقي (Quiz) وإرجاع روابطه مباشرة للتطبيق
 */
function createGoogleFormQuiz(exam, settings) {
  if (!exam || !Array.isArray(exam.questions) || exam.questions.length === 0) {
    throw new Error('لا توجد أسئلة لإنشاء الامتحان.');
  }

  settings = settings || {};
  var title = String(exam.title || 'امتحان إلكتروني').trim();
  var description = String(exam.description || '').trim();

  var form = FormApp.create(title);
  form.setIsQuiz(true);
  if (description) {
    form.setDescription(description);
  }

  form.setProgressBar(settings.progressBar !== false);
  form.setShowLinkToRespondAgain(false);
  form.setShuffleQuestions(!!settings.shuffleQuestions);
  form.setCollectEmail(!!settings.collectEmail);

  if (settings.limitOneResponse) {
    try {
      form.setLimitOneResponsePerUser(true);
    } catch (e) {
      // بعض الحسابات أو الإعدادات قد ترفض هذا الخيار
    }
  }

  var confirmation = String(settings.confirmationMessage || 'شكراً لك! تم استلام إجاباتك بنجاح.').trim();
  form.setConfirmationMessage(confirmation);

  // حقول بيانات الطالب الاختيارية
  if (settings.includeStudentName !== false) {
    var nameItem = form.addTextItem();
    nameItem.setTitle('الاسم الرباعي للطالب')
      .setRequired(true);
  }

  if (settings.includeStudentClass) {
    var classItem = form.addTextItem();
    classItem.setTitle('الشعبة / الصف / الرقم الجامعي')
      .setRequired(true);
  }

  // فاصل قسم للأسئلة إذا أضفنا بيانات الطالب
  if (settings.includeStudentName !== false || settings.includeStudentClass) {
    var section = form.addPageBreakItem();
    section.setTitle('أسئلة الامتحان');
    section.setHelpText('اقرأ كل سؤال بعناية قبل اختيار الإجابة.');
  }

  var totalPoints = 0;
  var createdQuestionsCount = 0;

  exam.questions.forEach(function(q) {
    var qText = String(q.question || '').trim();
    if (!qText) return;

    var qType = String(q.type || 'MULTIPLE_CHOICE').toUpperCase();
    var pts = Math.max(0, Math.round(Number(q.points) || 1));
    var explanation = String(q.explanation || '').trim();
    var options = Array.isArray(q.options) ? q.options.map(function(o) { return String(o || '').trim(); }).filter(Boolean) : [];
    var correctIndices = Array.isArray(q.correctIndices) ? q.correctIndices.map(Number) : [];

    if (qType === 'CHECKBOX' && options.length >= 2) {
      var cbItem = form.addCheckboxItem();
      cbItem.setTitle(qText)
        .setRequired(true)
        .setPoints(pts);

      var hasCorrect = false;
      var cbChoices = options.map(function(opt, idx) {
        var isCorrect = correctIndices.indexOf(idx) !== -1;
        if (isCorrect) hasCorrect = true;
        return cbItem.createChoice(opt, isCorrect);
      });
      if (!hasCorrect) {
        cbChoices[0] = cbItem.createChoice(options[0], true);
      }
      cbItem.setChoices(cbChoices);

      if (explanation) {
        var cbFeedback = FormApp.createFeedback().setText(explanation).build();
        cbItem.setFeedbackForCorrect(cbFeedback);
        cbItem.setFeedbackForIncorrect(cbFeedback);
      }
      totalPoints += pts;
      createdQuestionsCount++;
    } else if (qType === 'SHORT_ANSWER') {
      var textItem = form.addTextItem();
      textItem.setTitle(qText)
        .setRequired(true)
        .setPoints(pts);

      var modelAnswer = String(q.modelAnswer || '').trim();
      var fbText = '';
      if (modelAnswer) fbText += 'الإجابة النموذجية: ' + modelAnswer;
      if (explanation) fbText += (fbText ? '\n' : '') + explanation;

      if (fbText) {
        var genFb = FormApp.createFeedback().setText(fbText).build();
        textItem.setGeneralFeedback(genFb);
      }
      totalPoints += pts;
      createdQuestionsCount++;
    } else {
      // MULTIPLE_CHOICE أو TRUE_FALSE
      if (options.length < 2) {
        if (qType === 'TRUE_FALSE') {
          options = ['صح', 'خطأ'];
        } else {
          return;
        }
      }
      var mcItem = form.addMultipleChoiceItem();
      mcItem.setTitle(qText)
        .setRequired(true)
        .setPoints(pts);

      var correctIdx = correctIndices.length > 0 ? correctIndices[0] : 0;
      if (correctIdx < 0 || correctIdx >= options.length) correctIdx = 0;

      var mcChoices = options.map(function(opt, idx) {
        return mcItem.createChoice(opt, idx === correctIdx);
      });
      mcItem.setChoices(mcChoices);

      if (explanation) {
        var mcFeedback = FormApp.createFeedback().setText(explanation).build();
        mcItem.setFeedbackForCorrect(mcFeedback);
        mcItem.setFeedbackForIncorrect(mcFeedback);
      }
      totalPoints += pts;
      createdQuestionsCount++;
    }
  });

  if (createdQuestionsCount === 0) {
    throw new Error('لم يتم إضافة أي سؤال صالح إلى النموذج.');
  }

  // خيار إنشاء ورقة Google Sheets لحفظ استجابات الطلاب تلقائياً
  var sheetUrl = '';
  if (settings.createResponseSheet) {
    try {
      var ss = SpreadsheetApp.create('إجابات - ' + title);
      form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
      sheetUrl = ss.getUrl();
    } catch (e) {
      // تجاهل إن لم يمنح المستخدم إذن Sheets
    }
  }

  var editUrl = form.getEditUrl();
  var publishedUrl = form.getPublishedUrl();
  var shortUrl = publishedUrl;
  try {
    shortUrl = form.shortenFormUrl(publishedUrl);
  } catch (e) {
    shortUrl = publishedUrl;
  }

  var record = {
    id: form.getId(),
    title: title,
    questionCount: createdQuestionsCount,
    totalPoints: totalPoints,
    publishedUrl: publishedUrl,
    shortUrl: shortUrl,
    editUrl: editUrl,
    sheetUrl: sheetUrl,
    model: exam.model || '',
    createdAt: new Date().toISOString()
  };

  saveExamHistoryItem_(record);
  return record;
}

/**
 * قراءة سجل الامتحانات المنشأة
 */
function getExamHistory() {
  var raw = PropertiesService.getUserProperties().getProperty(HISTORY_KEY);
  if (!raw) return [];
  try {
    var list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

/**
 * حذف عنصر من السجل (لا يحذف النموذج من Google Drive)
 */
function deleteHistoryItem(formId) {
  var list = getExamHistory().filter(function(item) {
    return item.id !== formId;
  });
  PropertiesService.getUserProperties().setProperty(HISTORY_KEY, JSON.stringify(list));
  return list;
}

/* ==================== دوال مساعدة داخلية ==================== */

function getRequiredApiKey_() {
  var key = (PropertiesService.getUserProperties().getProperty(API_KEY_PROP) || '').trim();
  if (!key) {
    throw new Error('لم يتم ضبط مفتاح Gemini API بعد. افتح قسم "إعدادات Gemini AI Ultra" وأضف مفتاحك من Google AI Studio.');
  }
  return key;
}

function callGeminiApi_(url, apiKey, payload) {
  var res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-goog-api-key': apiKey
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  var status = res.getResponseCode();
  var text = res.getContentText() || '';

  if (status < 200 || status >= 300) {
    var msg = 'خطأ من Gemini API (' + status + ')';
    try {
      var errObj = JSON.parse(text);
      if (errObj && errObj.error && errObj.error.message) {
        msg += ': ' + errObj.error.message;
      }
    } catch (e) {
      msg += ': ' + text.substring(0, 300);
    }

    if (status === 401 || status === 403) {
      msg += '\nتأكد من أن مفتاح API صحيح ومقيّد لـ Gemini API في Google AI Studio، وأن الموديل المختار متاح لحسابك (الموديلات الأعلى مثل Carbon و Neon تتطلب رصيداً مدفوعاً أو رصيد Google AI Ultra الشهري).';
    } else if (status === 429) {
      msg += '\nتم تجاوز حد الطلبات المؤقت. انتظر دقيقة أو اختر موديلاً أسرع مثل gemini-3.8-flash.';
    } else if (status === 404) {
      msg += '\nالموديل المختار غير متوفر في حسابك حالياً. جرّب gemini-4-hydrogen أو gemini-3.8-flash.';
    }
    throw new Error(msg);
  }

  return JSON.parse(text);
}

function extractTextFromGeminiResponse_(data) {
  if (!data || !data.candidates || !data.candidates.length) {
    throw new Error('لم يُرجع Gemini أي محتوى. جرّب تعديل موضوع الامتحان أو المحاولة مجدداً.');
  }
  var parts = (data.candidates[0].content && data.candidates[0].content.parts) || [];
  var texts = parts.map(function(p) { return p.text || ''; }).filter(Boolean);
  if (!texts.length) {
    throw new Error('استجابة Gemini لا تحتوي على نص.');
  }
  return texts.join('\n');
}

function stripCodeFences_(str) {
  return String(str || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function normalizeExamObject_(raw, fallbackTitle, defaultPoints, language) {
  var isEnglish = String(language || '').toLowerCase().indexOf('eng') !== -1 ||
    String(language || '').indexOf('إنجليز') !== -1 ||
    String(language || '').indexOf('انجليز') !== -1;

  var questions = Array.isArray(raw.questions) ? raw.questions.map(function(q) {
    var type = String(q.type || 'MULTIPLE_CHOICE').toUpperCase();
    if (['MULTIPLE_CHOICE', 'TRUE_FALSE', 'CHECKBOX', 'SHORT_ANSWER'].indexOf(type) === -1) {
      type = 'MULTIPLE_CHOICE';
    }

    var options = Array.isArray(q.options) ? q.options.map(function(o) { return String(o || '').trim(); }).filter(Boolean) : [];
    var correctIndices = Array.isArray(q.correctIndices) ? q.correctIndices.map(Number).filter(function(n) {
      return !isNaN(n) && n >= 0;
    }) : [];

    if (type === 'TRUE_FALSE') {
      if (options.length !== 2) {
        options = isEnglish ? ['True', 'False'] : ['صح', 'خطأ'];
      }
      correctIndices = [correctIndices.length && correctIndices[0] === 1 ? 1 : 0];
    } else if (type === 'MULTIPLE_CHOICE') {
      if (options.length < 2) {
        options = ['الخيار الأول', 'الخيار الثاني', 'الخيار الثالث', 'الخيار الرابع'];
      }
      if (!correctIndices.length || correctIndices[0] >= options.length) {
        correctIndices = [0];
      } else {
        correctIndices = [correctIndices[0]];
      }
    } else if (type === 'CHECKBOX') {
      if (options.length < 2) {
        options = ['الخيار الأول', 'الخيار الثاني', 'الخيار الثالث', 'الخيار الرابع'];
      }
      correctIndices = correctIndices.filter(function(idx) { return idx < options.length; });
      if (!correctIndices.length) correctIndices = [0];
    } else {
      options = [];
      correctIndices = [];
    }

    return {
      type: type,
      question: String(q.question || '').trim(),
      options: options,
      correctIndices: correctIndices,
      modelAnswer: String(q.modelAnswer || '').trim(),
      explanation: String(q.explanation || '').trim(),
      points: Math.max(1, Math.round(Number(q.points) || defaultPoints))
    };
  }).filter(function(q) { return q.question.length > 0; }) : [];

  if (!questions.length) {
    throw new Error('لم يتمكن الذكاء الاصطناعي من توليد أسئلة صالحة.');
  }

  return {
    title: String(raw.title || fallbackTitle || 'امتحان إلكتروني').trim(),
    description: String(raw.description || '').trim(),
    questions: questions
  };
}

function saveExamHistoryItem_(item) {
  var list = getExamHistory();
  list.unshift(item);
  if (list.length > MAX_HISTORY) {
    list = list.slice(0, MAX_HISTORY);
  }
  PropertiesService.getUserProperties().setProperty(HISTORY_KEY, JSON.stringify(list));
}

function maskApiKey_(key) {
  var clean = String(key || '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••••••';
  return clean.substring(0, 4) + '••••••••' + clean.substring(clean.length - 4);
}
