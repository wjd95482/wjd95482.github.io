// Checks an app folder inside the browser. Files are read, never sent: the page also blocks connections (see app-check.html).
(function (root) {
  var SOURCE = /\.(jsx?|tsx?|mjs|dart|html|vue|svelte|astro)$/;
  // Code of other languages and settings: searched for secret keys only.
  var LANGUAGE = { py: 'Python', pyw: 'Python', ipynb: 'Python', java: 'Java', kt: 'Kotlin', swift: 'Swift', cs: 'C#', go: 'Go', rs: 'Rust', rb: 'Ruby', php: 'PHP', c: 'C/C++', cc: 'C/C++', cpp: 'C/C++', h: 'C/C++' };
  var SETTINGS = /\.(sh|bat|cmd|ps1|ya?ml|toml|ini|cfg|properties|plist|pem|key)$|(config|secret|credential|settings|service|account|key|token)[^\/]*\.json$/i;
  var ENV_FILE = /(^|\/)\.env(\.local|\.production)?$/;
  var RULES = /(^|\/)((firestore|storage)\.rules|database\.rules\.json)$/;
  var EXTRA = /(^|\/)(package\.json|app\.json|pubspec\.yaml|requirements\.txt|\.gitignore|app\/build\.gradle(\.kts)?)$/;
  // Installed packages and build results, not the person's own code.
  var SKIP = ['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', 'Pods', 'venv', 'env', 'virtualenv', 'site-packages', '__pycache__', '_internal', 'target', 'bin', 'obj', 'EBWebView'];
  var GENERATED = /^(src\/|lib\/|public\/)?addmememark\//;
  var NOT_SHIPPED = /(^|\/)(tests?|__tests__|e2e|scripts|integration_test)\/|\.(test|spec|config)\.\w+$|_test\.dart$/;
  var AI_KEY = /sk-(?=[\w-]*\d)(?=[\w-]*[A-Z])[\w-]{24,}/;
  var OTHER_KEY = /\b(sk_live_[A-Za-z0-9]{16,}|rk_live_[A-Za-z0-9]{16,}|sb_secret_[\w-]{16,}|AKIA[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|hf_[A-Za-z0-9]{30,}|xox[bp]-[\w-]{20,})\b|-----BEGIN (RSA |EC )?PRIVATE KEY-----/;
  var SENSITIVE = ['CAMERA', 'RECORD_AUDIO', 'ACCESS_FINE_LOCATION', 'ACCESS_BACKGROUND_LOCATION', 'READ_CONTACTS', 'READ_SMS', 'READ_MEDIA_IMAGES'];

  function enter(path) {
    var name = path.split('/').pop();
    return name[0] !== '.' && SKIP.indexOf(name) < 0;
  }
  function language(path) { return LANGUAGE[path.split('.').pop().toLowerCase()]; }
  function wanted(path) {
    return SOURCE.test(path) || !!language(path) || EXTRA.test(path) || ENV_FILE.test(path) || RULES.test(path) || /(^|\/)addmememark\/config\.(json|dart)$/.test(path) || (SETTINGS.test(path) && !/(^|\/)(package-lock|tokenizer_config)\.json$/.test(path));
  }

  /** Supabase keys are tokens with the role written inside. */
  function serviceRole(line) {
    var m = /eyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+/.exec(line);
    if (!m) return false;
    try { return /"service_role"/.test(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return false; }
  }
  function secret(line) { return new RegExp('[\'"`]' + AI_KEY.source + '[\'"`]').test(line) || OTHER_KEY.test(line) || serviceRole(line); }
  // Scripts and settings hold values without quotes.
  function plainSecret(line) { return new RegExp('(^|[\\s\'"=:])' + AI_KEY.source).test(line) || OTHER_KEY.test(line) || serviceRole(line); }
  /** Rules that let anyone write. Reading is often public on purpose. */
  function openRules(text) {
    var code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    return /allow\s+[\w\s,]*\b(write|create|update|delete)\b[\w\s,]*(:\s*if\s+(true|request\.time\s*<\s*timestamp\.date\([^)]*\))\s*)?;/.test(code) || /"\.write"\s*:\s*("?true"?|"now\s*<\s*\d+")/.test(code);
  }
  function json(text) { try { return JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) { return null; } }

  function kindOf(files, dir) {
    var pkg = files[dir + 'package.json'] !== undefined ? json(files[dir + 'package.json']) || {} : null;
    var deps = Object.assign({}, pkg && pkg.dependencies, pkg && pkg.devDependencies);
    if (/^\s+sdk:\s*flutter\s*$/m.test(files[dir + 'pubspec.yaml'] || '')) return 'flutter';
    if (deps.expo) return 'expo';
    if (deps['react-native']) return 'native';
    if (deps.electron || deps['@tauri-apps/api']) return 'desktop';
    if (deps.react || deps.vue || deps.svelte || deps.astro || deps['@angular/core'] || files[dir + 'index.html'] !== undefined) return 'web';
    return pkg ? 'other' : null;
  }
  /** People often drop the folder above the project. Real app folders come before a lone index.html, which may be a guide or a part of a program. */
  function findProjects(files) {
    var dirs = {};
    Object.keys(files).forEach(function (p) { if (/(^|\/)(package\.json|pubspec\.yaml|index\.html)$/.test(p)) dirs[p.replace(/[^/]*$/, '')] = true; });
    return Object.keys(dirs).map(function (dir) {
      var kind = kindOf(files, dir), page = kind === 'web' && files[dir + 'package.json'] === undefined;
      return { dir: dir, kind: kind, page: page, rank: kind === 'other' ? 2 : page && dir ? 1 : 0, depth: dir.split('/').length };
    }).filter(function (d) { return d.kind; })
      .sort(function (a, b) { return a.rank - b.rank || a.depth - b.depth || (a.dir < b.dir ? -1 : 1); });
  }
  /** What the folder is, and where its app starts. */
  function identify(files, sources) {
    var projects = findProjects(files), first = projects[0] || null;
    var code = Object.keys(files).filter(language);
    if (first && first.rank === 0 && !first.page) {
      var others = projects.filter(function (d) { return d.rank === 0 && d !== first && d.dir.indexOf(first.dir || '/') !== 0; });
      return { kind: first.kind, dir: first.dir, others: others.map(function (d) { return d.dir.replace(/\/$/, ''); }) };
    }
    if (code.length) {
      var text = code.map(function (p) { return files[p]; }).join('\n') + (files['requirements.txt'] || '');
      var windowed = /^\s*(import|from)\s+(webview|tkinter|customtkinter|PyQt\d|PySide\d|wx|eel|pygame)\b|System\.Windows|javax\.swing/m.test(text);
      var server = /^\s*(import|from)\s+(flask|django|fastapi|streamlit|gradio|starlette)\b|Microsoft\.AspNetCore|org\.springframework|net\/http|<\?php/m.test(text);
      if (/com\.android\.application|import (UIKit|SwiftUI)\b/.test(text + (files['app/build.gradle.kts'] || files['app/build.gradle'] || ''))) return { kind: 'program', dir: '', guess: 'store', others: [] };
      if (windowed || !server && (!first || code.length > sources.length)) return { kind: 'program', dir: '', guess: 'own', others: [] };
      if (!first || first.kind === 'other') return { kind: 'program', dir: '', guess: 'site', others: [] };
    }
    return first && { kind: first.kind, dir: first.dir, others: [] };
  }

  /**
   * all: { path: text }. purpose: 'store' | 'site' | 'own' (a PC program or something only you use), guessed when left out.
   * Returns null when there is no code. Secret keys and open databases are searched in the whole folder.
   */
  function checkApp(all, purpose) {
    var paths = Object.keys(all).sort(), project = identify(all, paths.filter(function (p) { return SOURCE.test(p); }));
    if (!project) return null;
    var kind = project.kind, files = {}, issues = [], native = kind === 'expo' || kind === 'flutter' || kind === 'native';
    purpose = purpose || project.guess || (native ? 'store' : kind === 'web' ? 'site' : 'own');
    Object.keys(all).forEach(function (p) { if (p.indexOf(project.dir) === 0) files[p.slice(project.dir.length)] = all[p]; });
    var read = function (p) { return files[p] === undefined ? null : files[p]; };
    var full = function (p) { return project.dir + p; };
    var add = function (level, id, at) { issues.push({ level: level, id: id, at: at || [] }); };
    var sources = Object.keys(files).filter(function (p) { return SOURCE.test(p) && !GENERATED.test(p) && p.indexOf('android/') !== 0; }).sort();
    var find = function (test, shippedOnly) {
      var hits = [];
      sources.forEach(function (p) {
        if (shippedOnly && NOT_SHIPPED.test(p)) return;
        files[p].split('\n').forEach(function (line, i) { if (test(line)) hits.push(full(p) + ':' + (i + 1)); });
      });
      return hits;
    };
    var by = function (pattern) { return function (line) { return pattern.test(line); }; };
    var warnAt = function (id, hits) { if (hits.length) add('warn', id, hits); };
    var mobile = purpose === 'store';

    var keys = [], loose = [];
    var ignored = function (envPath) { // by a .gitignore next to the file or in a folder above it
      var parts = envPath.split('/').slice(0, -1);
      for (var n = parts.length; n >= 0; n--) if (/^\/?(\*\*\/)?\.env\*?\s*$/m.test(all[parts.slice(0, n).concat('.gitignore').join('/')] || '')) return true;
      return false;
    };
    paths.forEach(function (p) {
      var env = ENV_FILE.test(p), dir = p.replace(/[^/]*$/, ''), test = secret, bundled = false;
      if (env) {
        bundled = new RegExp('^\\s*-\\s*' + p.slice(dir.length).replace(/\./g, '\\.') + '\\s*$', 'm').test(all[dir + 'pubspec.yaml'] || '');
        test = function (line) { return plainSecret(line) && (bundled || /^\s*(export\s+)?(EXPO_PUBLIC_|NEXT_PUBLIC_|VITE_|REACT_APP_)/.test(line)); };
        if (/\.env$/.test(p) && !ignored(p)) loose.push(p);
      } else if (!SOURCE.test(p) && !language(p)) test = plainSecret;
      else if (GENERATED.test(p)) return;
      all[p].split('\n').forEach(function (line, i) { if (test(line)) keys.push(p + ':' + (i + 1)); });
    });
    if (keys.length) add('error', 'exposed-key', keys);
    var open = paths.filter(function (p) { return RULES.test(p) && openRules(all[p]); });
    if (open.length) add('error', 'open-database', open);
    warnAt('env-not-ignored', loose);

    if (kind === 'expo' && mobile) {
      if (sources.some(function (p) { return /^app\.config\.[jt]s$/.test(p); })) add('manual', 'app-details');
      else {
        var app = (json(read('app.json') || '{}') || {}).expo || {}, android = app.android || {}, ios = app.ios || {};
        var names = [android.package, ios.bundleIdentifier].filter(Boolean);
        if (!names.length) add('warn', 'no-app-name-id', [full('app.json')]);
        else if (names.some(function (n) { return /^com\.(example|anonymous)\b/.test(n); })) add('error', 'sample-app-name-id', [full('app.json')]);
        if (!app.icon && !android.icon && !android.adaptiveIcon) add('warn', 'no-icon', [full('app.json')]);
        if (!app.version) add('warn', 'no-version', [full('app.json')]);
        var asked = (android.permissions || []).map(function (p) { return String(p).split('.').pop(); }).filter(function (p) { return SENSITIVE.indexOf(p) >= 0; });
        if (asked.length) add('manual', 'permissions', asked);
      }
    }
    if (mobile) {
      var file = ['android/app/build.gradle.kts', 'android/app/build.gradle', 'app/build.gradle.kts', 'app/build.gradle'].filter(function (f) { return read(f) !== null; })[0], gradle = file ? read(file) : '';
      if (kind !== 'expo' && /applicationId\s*=?\s*["']com\.example\b/.test(gradle)) add('error', 'sample-app-name-id', [full(file)]);
      // React Native puts the debug key in its debug block too, so only Flutter's single setting is certain.
      if (kind === 'flutter' && /^\s*signingConfig\s*=?\s*signingConfigs\.(debug\b|getByName\("debug"\))/m.test(gradle)) add('error', 'debug-signing', [full(file)]);
    }
    var page = ['index.html', 'public/index.html', 'src/index.html'].filter(function (f) { return read(f) !== null; })[0];
    // The page of a server program can be anywhere. A template without its own <head> says nothing.
    if (!page && !native) page = sources.filter(function (p) { return /(^|\/)index\.html$/.test(p) && /<head/i.test(files[p]); }).sort(function (a, b) { return a.split('/').length - b.split('/').length; })[0];
    var html = !native && purpose === 'site' && page ? read(page) : null;
    if (html !== null) {
      if (!/<meta[^>]+name=["']viewport["']/i.test(html)) add('warn', 'no-viewport', [full(page)]);
      if (!/<title>/i.test(html) || /<title>\s*(|Vite( \+ .*)?|React App|Document|Create Next App|Untitled.*)\s*<\/title>/i.test(html)) add('warn', 'default-title', [full(page)]);
      if (!/<meta[^>]+name=["']description["']/i.test(html)) add('warn', 'no-description', [full(page)]);
    } else if (kind === 'web' && purpose === 'site') warnAt('default-title', find(by(/title:\s*['"]Create Next App['"]/)));

    if (purpose !== 'own') {
      warnAt('local-address', find(by(/\bhttps?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d+\.\d+)\b/), true));
      warnAt('unfinished-text', find(by(/lorem ipsum|coming soon|(기능|서비스|페이지)[은는이가]?\s*준비\s?중/i), true));
      if (!paths.some(function (p) { return (SOURCE.test(p) || language(p)) && !GENERATED.test(p) && /privacy|개인정보/i.test(all[p]); })) add('warn', 'no-privacy-policy');
      if (mobile && find(by(/createUserWithEmailAndPassword|\.signUp\(|signInWithOAuth|signInWithPopup|signInWithCredential/)).length && !find(by(/delete[_-]?(my[_-]?)?(account|user)|delete (my |your )?account|탈퇴|계정\s?삭제/i)).length) add('warn', 'no-account-deletion');
      var testAds = find(by(/3940256099942544/), true);
      if (/3940256099942544/.test(read('app.json') || '')) testAds.push(full('app.json'));
      if (/"testMode":\s*true/.test(read('addmememark/config.json') || '')) testAds.push(full('addmememark/config.json'));
      warnAt('test-ads', testAds);
      warnAt('click-encouragement', find(by(/광고(를|좀)?\s*(꼭\s*)?(클릭|눌러)|click\s+(on\s+)?(the|our|this|an?)\s+ads?\b|support us by clicking/i)));
    }
    if (mobile) { add('manual', 'release-build'); add('manual', 'data-safety'); }
    var rank = { error: 0, warn: 1, manual: 2 };
    issues.sort(function (a, b) { return rank[a.level] - rank[b.level]; });
    var counts = {};
    paths.forEach(function (p) { var l = language(p) || (SOURCE.test(p) ? 'web' : ''); if (l) counts[l] = (counts[l] || 0) + 1; });
    return { kind: kind, dir: project.dir, purpose: purpose, counts: counts, others: project.others, issues: issues };
  }

  if (typeof module === 'object' && module.exports) { module.exports = { checkApp: checkApp, enter: enter, wanted: wanted }; return; }

  var doc = root.document, $ = function (id) { return doc.getElementById(id); };
  if (!$('drop')) return;
  var ko = doc.documentElement.lang !== 'en';
  // [what is wrong, why it matters, what to do]
  var TEXT = ko ? {
    'exposed-key': ['비밀 키가 코드에 들어 있습니다', '앱이나 사이트를 가진 사람은 이 키를 꺼낼 수 있습니다. 남이 쓴 요금을 내거나 데이터를 빼앗길 수 있습니다.', '키를 발급한 서비스에서 이 키를 삭제하고 새로 만드세요. 새 키는 서버에만 둡니다.'],
    'open-database': ['데이터베이스에 누구나 쓸 수 있습니다', '모르는 사람이 데이터를 바꾸거나 지울 수 있습니다. 개발용으로 잠시 열어 둔 규칙이 남은 경우가 많습니다.', '로그인한 사람이 자기 데이터만 바꿀 수 있게 규칙을 고치세요.'],
    'sample-app-name-id': ['앱 고유 이름이 예시 그대로입니다', 'com.example 같은 이름으로는 스토어에 올릴 수 없고, 출시한 뒤에는 바꿀 수 없습니다.', 'com.내이름.앱이름 같은 나만의 이름으로 바꾸세요.'],
    'debug-signing': ['출시용 앱이 개발용 열쇠로 서명됩니다', 'Google Play가 받지 않습니다.', '업로드 키를 만들어 출시용 서명에 연결하세요. 키 파일과 비밀번호는 잃어버리지 않게 따로 보관하세요.'],
    'no-viewport': ['휴대폰 화면에 맞춰져 있지 않습니다', '휴대폰에서 글자가 아주 작게 보입니다.', '<head>에 viewport 태그를 넣으세요.'],
    'local-address': ['내 컴퓨터에서만 되는 주소가 있습니다', '다른 사람의 휴대폰이나 컴퓨터에서는 연결되지 않습니다.', '공개된 서버 주소로 바꾸세요. 개발할 때만 쓰는 코드라면 그대로 둬도 됩니다.'],
    'unfinished-text': ['미완성으로 보이는 문구가 있습니다', '스토어 심사에서 거절될 수 있습니다.', '기능을 완성하거나 화면에서 빼세요.'],
    'no-privacy-policy': ['개인정보처리방침이 보이지 않습니다', '스토어와 구글 광고가 요구합니다. 정보를 모으지 않고 광고도 없는 사이트라면 필요 없을 수 있습니다.', '실제로 모으는 정보를 적은 페이지를 만들고 앱에서 열 수 있게 연결하세요.'],
    'no-account-deletion': ['가입은 있는데 계정 삭제가 없습니다', '스토어는 앱 안에서 계정을 삭제할 수 있어야 한다고 요구합니다.', '설정 화면에 계정 삭제 기능을 넣으세요.'],
    'env-not-ignored': ['비밀 값을 적는 .env 파일이 보호되지 않습니다', 'GitHub에 올릴 때 비밀 키가 함께 공개될 수 있습니다.', '.gitignore에 .env를 한 줄 추가하세요. 이미 올렸다면 키를 새로 만드세요.'],
    'no-app-name-id': ['앱 고유 이름이 정해지지 않았습니다', '스토어에 올리려면 필요하고, 출시한 뒤에는 바꿀 수 없습니다.', 'app.json에 com.내이름.앱이름 형식으로 정하세요.'],
    'no-icon': ['앱 아이콘이 없습니다', '기본 아이콘으로 출시됩니다.', '1024x1024 PNG 그림을 만들어 app.json의 icon에 연결하세요.'],
    'no-version': ['앱 버전이 없습니다', '업데이트를 구분하기 어렵습니다.', 'app.json에 "version": "1.0.0"처럼 적으세요.'],
    'default-title': ['사이트 제목이 처음 상태 그대로입니다', '검색 결과와 브라우저 탭에 이 제목이 나옵니다.', '무엇을 하는 사이트인지 알 수 있는 제목으로 바꾸세요.'],
    'no-description': ['사이트 설명이 없습니다', '검색 결과의 제목 아래에 엉뚱한 글이 나올 수 있습니다.', '<head>에 description 태그를 넣으세요.'],
    'test-ads': ['시험용 광고로 설정되어 있습니다', '그대로 출시하면 수익이 생기지 않습니다.', '출시할 때 내 광고 ID로 바꾸세요. 개발 중이라면 지금 상태가 맞습니다.'],
    'click-encouragement': ['광고를 눌러 달라는 말일 수 있습니다', '광고 클릭을 부탁하면 광고 계정이 정지될 수 있습니다.', '그런 뜻이라면 지우세요. 규칙을 설명하는 글이라면 괜찮습니다.'],
    'app-details': ['앱 이름, 아이콘, 버전은 확인하지 못했습니다', '설정이 코드로 되어 있어 이 점검으로는 읽을 수 없습니다.', 'AI에게 "npx expo config 결과에서 앱 이름, 아이콘, 버전을 확인해줘"라고 부탁하세요.'],
    permissions: ['민감한 권한을 요청합니다', 'Google Play에서 이유를 물을 수 있습니다.', '앱이 실제로 쓰지 않는 권한은 빼세요.'],
    'release-build': ['출시용 앱을 휴대폰에 설치해 켜 보세요', '개발할 때는 나타나지 않는 문제가 있습니다.', '켜기, 주요 화면 열기, 껐다 켜기를 해 보세요.'],
    'data-safety': ['스토어의 데이터 양식을 실제와 맞게 적으세요', '광고도 기기 식별자를 사용하므로 함께 적어야 합니다.', '모으는 정보를 AI와 함께 목록으로 만든 뒤 작성하세요.']
  } : {
    'exposed-key': ['A secret key is in the code', 'Anyone who has the app or site can take it, run up your bill or get into your data.', 'Delete this key at the service that issued it and create a new one. Keep the new key on a server only.'],
    'open-database': ['Anyone can write to your database', 'Strangers can change or delete your data. This is often a rule opened for development and then forgotten.', 'Change the rules so that signed-in users can only change their own data.'],
    'sample-app-name-id': ['The app still has a sample package name', 'Stores refuse names such as com.example, and the name can never change after release.', 'Choose your own, such as com.yourname.appname.'],
    'debug-signing': ['The release build is signed with the debug key', 'Google Play refuses it.', 'Create an upload key and use it for release builds. Keep the key file and its password somewhere safe.'],
    'no-viewport': ['The page is not set up for phones', 'Text looks tiny on a phone.', 'Add a viewport tag to <head>.'],
    'local-address': ['An address only works on your computer', 'Other phones and computers cannot reach it.', 'Use the address of your published server. Code that only runs during development can stay.'],
    'unfinished-text': ['Some text looks unfinished', 'Store review may reject the app.', 'Finish the feature or take it off the screen.'],
    'no-privacy-policy': ['No privacy policy was found', 'Stores and Google ads ask for one. A site that collects nothing and has no ads may not need it.', 'Publish a page that lists the data you really collect, and link to it from the app.'],
    'no-account-deletion': ['People can sign up but not delete their account', 'Stores require account deletion inside the app.', 'Add it to the settings screen.'],
    'env-not-ignored': ['Your .env file with secret values is not protected', 'Its keys can become public when you push to GitHub.', 'Add a line with .env to .gitignore. If it was already pushed, replace the keys.'],
    'no-app-name-id': ['The app has no package name yet', 'Stores need one, and it can never change after release.', 'Set it in app.json, such as com.yourname.appname.'],
    'no-icon': ['The app has no icon', 'It would be released with the default icon.', 'Make a 1024x1024 PNG and set it as icon in app.json.'],
    'no-version': ['The app has no version', 'Updates are hard to tell apart.', 'Set "version": "1.0.0" in app.json.'],
    'default-title': ['The site still has its starter title', 'Search results and browser tabs show this title.', 'Say what the site does.'],
    'no-description': ['The site has no description', 'Search results may show unrelated text under the title.', 'Add a description tag to <head>.'],
    'test-ads': ['The app is set to test ads', 'If you release it like this, it earns nothing.', 'Switch to your own ad IDs for the release. During development this is correct.'],
    'click-encouragement': ['Some text may ask people to click ads', 'Asking for clicks can get your ad account suspended.', 'Remove it if so. Text that only explains the rule is fine.'],
    'app-details': ['The app name, icon and version were not checked', 'Your settings are written as code, which this check cannot read.', 'Ask your AI to check them in the output of npx expo config.'],
    permissions: ['The app asks for sensitive permissions', 'Google Play may ask you to explain them.', 'Remove the ones your app does not use.'],
    'release-build': ['Install the release build on a phone and open it', 'Some problems never appear during development.', 'Open it, visit the main screens, then close and open it again.'],
    'data-safety': ['Fill in the data forms of the store to match your app', 'Ads count too, because they use a device identifier.', 'List what you collect with your AI first, then fill in the form.']
  };
  var KIND = ko ? { expo: 'Expo 앱', flutter: 'Flutter 앱', native: 'React Native 앱', web: '웹사이트', desktop: 'PC 프로그램', other: '프로젝트', program: '프로그램' } : { expo: 'Expo app', flutter: 'Flutter app', native: 'React Native app', web: 'Website', desktop: 'Desktop app', other: 'Project', program: 'Program' };
  var GROUP = ko ? { error: '먼저 고치세요', warn: '확인해 보세요', manual: '직접 확인할 것' } : { error: 'Fix first', warn: 'Take a look', manual: 'Check by hand' };
  var el = function (tag, text, className) { var e = doc.createElement(tag); if (text) e.textContent = text; if (className) e.className = className; return e; };
  var places = function (at) { return at.slice(0, 5).join(', ') + (at.length > 5 ? (ko ? ' 외 ' + (at.length - 5) + '곳' : ' and ' + (at.length - 5) + ' more') : ''); };

  function request(issues) {
    var lines = ko
      ? ['점검에서 아래 문제가 나왔어. 하나씩 고쳐줘.', '고치기 전에 코드를 직접 확인하고, 문제가 아니라면 이유를 알려줘.', '비밀 키를 찾아도 값은 화면에 보여주지 마.', '내가 직접 해야 하는 일은 마지막에 순서대로 적어줘.', '']
      : ['A check found the problems below. Fix them one by one.', 'Look at the code before you change it, and tell me if something is not a problem.', 'Never print the value of a secret key.', 'At the end, list the steps only I can do, in order.', ''];
    return lines.concat(issues.map(function (i, n) { return (n + 1) + '. ' + TEXT[i.id][0] + (i.at.length ? ' (' + places(i.at) + ')' : '') + '\n   ' + TEXT[i.id][2]; })).join('\n');
  }

  /** Says plainly what was looked at, so that no result reads as more than it is. */
  function scope(r) {
    var langs = Object.keys(r.counts).filter(function (l) { return l !== 'web'; }), out = [];
    var list = langs.map(function (l) { return l + ' ' + r.counts[l] + (ko ? '개' : ''); });
    if (r.counts.web) list.push((ko ? '화면·웹 코드 ' : 'web and app code ') + r.counts.web + (ko ? '개' : ''));
    out.push((ko ? '종류: ' : '') + KIND[r.kind] + (r.dir ? ' (' + r.dir.replace(/\/$/, '') + ')' : '') + (ko ? '. 읽은 코드 파일: ' : '. Code files read: ') + list.join(', ') + '.');
    if (langs.length) out.push(ko ? langs.join(', ') + ' 코드는 비밀 키만 찾아봅니다. 기능이나 다른 보안 문제는 확인하지 않습니다.' : langs.join(', ') + ' code is searched for secret keys only, not for how it works or other security problems.');
    if (r.others.length) out.push(ko ? '다른 앱도 들어 있습니다: ' + places(r.others) + '. 비밀 키는 함께 찾았지만 나머지는 그 폴더를 따로 넣어 확인하세요.' : 'There are other apps too: ' + places(r.others) + '. Secret keys were searched there as well. Drop those folders on their own for the rest.');
    return out.join(' ');
  }

  var last = null, lastNote = '';
  function show(files, note, purpose) {
    var r = checkApp(files, purpose);
    if (!r) return false;
    last = files; lastNote = note || '';
    $('report').hidden = false;
    doc.querySelectorAll('[data-purpose]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.purpose === r.purpose)); });
    var of = function (level) { return r.issues.filter(function (i) { return i.level === level; }); };
    var errors = of('error').length, warns = of('warn').length, own = r.purpose === 'own';
    $('verdict').className = 'verdict ' + (errors ? 'bad' : warns ? 'soso' : 'good');
    $('verdict').textContent = errors ? (ko ? (own ? '' : '아직 출시하지 마세요. ') + '먼저 고칠 것이 ' + errors + '개 있습니다.' : (own ? '' : 'Do not launch yet: ') + errors + (errors === 1 ? ' thing' : ' things') + ' to fix first.')
      : warns ? (ko ? '급한 문제는 찾지 못했습니다. 확인할 것이 ' + warns + '개 있습니다.' : 'No urgent problems found. ' + warns + (warns === 1 ? ' thing' : ' things') + ' to look at.')
      : own ? (ko ? '노출된 비밀 키나 열린 데이터베이스는 찾지 못했습니다.' : 'No exposed secret keys or open databases found.')
      : (ko ? '찾은 문제가 없습니다.' : 'No problems found.');
    $('scope').textContent = (lastNote ? lastNote + ' ' : '') + scope(r);
    $('groups').textContent = '';
    ['error', 'warn', 'manual'].forEach(function (level) {
      if (!of(level).length) return;
      $('groups').appendChild(el('h3', GROUP[level]));
      var list = el('ul', '', 'found ' + level);
      of(level).forEach(function (i) {
        var li = el('li');
        li.appendChild(el('strong', TEXT[i.id][0]));
        if (i.at.length) li.appendChild(el('code', places(i.at)));
        li.appendChild(el('p', TEXT[i.id][1]));
        li.appendChild(el('p', TEXT[i.id][2], 'do'));
        list.appendChild(li);
      });
      $('groups').appendChild(list);
    });
    var fixable = r.issues.filter(function (i) { return i.level !== 'manual'; });
    $('fix').hidden = !fixable.length;
    $('request').textContent = request(fixable);
    if (!purpose) $('verdict').focus();
    return true;
  }

  var LIMIT = 4000;
  function collector() {
    var files = {}, count = 0, full = false, missed = 0;
    return {
      add: async function (path, file) {
        if (!wanted(path)) return;
        if (count >= LIMIT) { full = true; return; }
        // One locked or cloud-only file must not stop the whole check.
        try {
          var f = await file();
          if (f.size > 1e6) return;
          files[path] = await f.text();
        } catch (e) { missed += 1; return; }
        count += 1;
        if (count % 50 === 0) $('message').textContent = (ko ? '읽는 중: ' : 'Reading: ') + count;
      },
      done: function () { return { files: files, full: full, missed: missed }; }
    };
  }
  async function walkEntry(entry, path, into) {
    if (entry.isFile) return into.add(path, function () { return new Promise(function (ok, no) { entry.file(ok, no); }); });
    var reader = entry.createReader();
    for (;;) { // a reader hands out at most 100 entries at a time
      var batch = await new Promise(function (ok, no) { reader.readEntries(ok, no); });
      if (!batch.length) return;
      for (var e of batch) if (e.isFile || enter(path + e.name)) await walkEntry(e, path + e.name + (e.isFile ? '' : '/'), into);
    }
  }
  async function walkHandle(dir, path, into) {
    for await (var h of dir.values()) {
      if (h.kind === 'file') await into.add(path + h.name, h.getFile.bind(h));
      else if (enter(path + h.name)) await walkHandle(h, path + h.name + '/', into);
    }
  }

  async function run(read) {
    $('report').hidden = true;
    $('message').textContent = ko ? '읽는 중입니다.' : 'Reading.';
    try {
      var into = collector();
      await read(into);
      var got = into.done();
      $('message').textContent = got.full ? (ko ? '파일이 많아 ' + LIMIT + '개까지만 확인했습니다. 앱 폴더만 골라 다시 해 보세요.' : 'Too many files: only the first ' + LIMIT + ' were checked. Try the app folder itself.')
        : got.missed ? (ko ? '파일 ' + got.missed + '개는 읽지 못해 확인하지 않았습니다.' : got.missed + ' files could not be read and were not checked.') : '';
      if (!show(got.files)) $('message').textContent = ko ? '확인할 수 있는 코드를 찾지 못했습니다. 코드 파일이 들어 있는 폴더를 넣어 주세요.' : 'No code found that can be checked. Use the folder that contains your code files.';
    } catch (e) {
      $('message').textContent = ko ? '폴더를 읽지 못했습니다. 다시 시도하거나 다른 브라우저를 써 보세요.' : 'The folder could not be read. Try again or use another browser.';
    }
  }

  $('choose').addEventListener('click', async function () {
    if (!root.showDirectoryPicker) { $('folder').click(); return; }
    var dir;
    try { dir = await root.showDirectoryPicker(); } catch (e) { if (e.name !== 'AbortError') $('folder').click(); return; }
    run(function (into) { return walkHandle(dir, '', into); });
  });
  $('folder').addEventListener('change', function () {
    var picked = Array.from($('folder').files);
    $('folder').value = '';
    if (picked.length) run(async function (into) {
      for (var f of picked) {
        var path = f.webkitRelativePath.split('/').slice(1), ok = path.slice(0, -1).every(function (_, i) { return enter(path.slice(0, i + 1).join('/')); });
        if (ok) await into.add(path.join('/'), async function () { return f; });
      }
    });
  });
  // The whole page takes the folder, so a near miss still works.
  var over = function (on) { $('drop').classList.toggle('over', on); };
  ['dragenter', 'dragover'].forEach(function (t) {
    doc.addEventListener(t, function (e) {
      if (Array.from(e.dataTransfer.types).indexOf('Files') < 0) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      over(true);
    });
  });
  doc.addEventListener('dragleave', function (e) { if (!e.relatedTarget) over(false); });
  doc.addEventListener('drop', function (e) {
    e.preventDefault();
    over(false);
    var entries = Array.from(e.dataTransfer.items).map(function (i) { return i.webkitGetAsEntry && i.webkitGetAsEntry(); }).filter(Boolean);
    root.scrollTo(0, 0);
    if (!entries.length) {
      $('report').hidden = true;
      $('message').textContent = ko ? '이 방법으로는 폴더를 받지 못했습니다. "폴더 고르기" 버튼을 눌러 주세요.' : 'The folder could not be taken this way. Please use the "Choose a folder" button.';
      return;
    }
    run(async function (into) {
      if (entries.length === 1 && entries[0].isDirectory) return walkEntry(entries[0], '', into);
      for (var x of entries) if (x.isFile || enter(x.name)) await walkEntry(x, x.name + (x.isFile ? '' : '/'), into);
    });
  });
  if (root.location.hash === '#drop') $('message').textContent = ko ? '여기에 폴더를 한 번 더 놓아 주세요.' : 'Please drop the folder here once more.';
  doc.querySelectorAll('[data-purpose]').forEach(function (b) { b.addEventListener('click', function () { show(last, lastNote, b.dataset.purpose); }); });
  $('sample').addEventListener('click', function () {
    var fake = 'sk-' + 'aB3'.repeat(12);
    $('message').textContent = '';
    show({
      'package.json': '{"dependencies":{"expo":"*"}}', 'app.json': '{"expo":{"version":"1.0.0","icon":"i.png","android":{"package":"com.example.diary"}}}',
      'src/ai.js': 'const url = "http://localhost:3000/chat";\nconst key = "' + fake + '";', 'src/Login.js': 'auth.signUp({ email });',
      'firestore.rules': 'allow read, write: if true;'
    }, ko ? '예시로 만든 앱의 결과입니다.' : 'This is the result for a made-up app.');
  });
})(typeof window === 'object' ? window : globalThis);
