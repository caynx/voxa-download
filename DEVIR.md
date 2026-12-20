# Voxa — Teknik Devir Dökümanı

Bu dosya, Voxa projesine devam edecek başka bir yapay zekâ ya da geliştirici için yazıldı.
Son güncelleme: 20 Aralık 2026.

## 1. Proje nedir?

Voxa (eski adı Orbit), Türkçe/İngilizce bir Windows masaüstü sohbet uygulamasıdır.
Discord benzeri bir düzeni vardır: arkadaşlar, DM, sunucular, kanallar, sesli/yazılı sohbet,
ekran paylaşımı. Renk teması kırmızıdır (Discord renkleri kullanılmaz, düzen referanstır).

Bileşenler:

| Bileşen | Yer | Teknoloji |
|---|---|---|
| Masaüstü istemci | `desktop/` | Native C# / WPF, .NET 8, `net8.0-windows`, tek dosya exe |
| Sunucu | `server/index.ts` | Bun + `bun:sqlite` + WebSocket + WebRTC sinyalleşme |
| Web arayüzü (React) | `src/`, `index.html` | React 19 + Vite; derlenince `dist/` olur, `server/embedded.ts` içine gömülür |
| İndirme sayfası | `site/public/index.html` | Statik HTML, GitHub Pages'e yüklenir |
| Kurulum dosyası | `scripts/VoxaDesktop.iss` | Inno Setup 6 |
| Ortak sunucu | Fly.io `voxa-backend` | Docker (`Dockerfile`), bölge `fra`, volume `voxa_data` → `/data` |

Not: Proje bir git deposu değildir (`.git` yok). Kod yalnızca bu klasördedir.

## 2. Klasör haritası

```
desktop/            WPF istemci kaynakları
  Voxa.csproj       Proje dosyası (NAudio, Concentus, OpenCvSharp4)
  App.xaml(.cs)     Uygulama kaynakları, koyu kırmızı stiller
  MainWindow.xaml(.cs)  Ana pencere, tepsi (tray) simgesi, oturum yönetimi
  AuthView.xaml(.cs)    Giriş / kayıt ekranı
  MainView.xaml(.cs)    Sohbet arayüzü (Discord düzeni, panel sürükleme, sesler)
  MainVms.cs, Models.cs ViewModel ve veri modelleri
  Api.cs            HTTP istemcisi (Bearer token, JSON)
  Realtime.cs       WebSocket istemcisi (/ws?token=...)
  VoiceClient.cs    Sesli sohbet, ekran paylaşımı (WebRTC, Opus/Concentus, NAudio)
  Sounds.cs         Kodla sentezlenen ses efektleri (UiSounds / NotificationSound tercihleri)
  SettingsWindow.xaml(.cs) Ayarlar (dil, ses, sunucu adresi, cihazlar, mikrofon)
  ServerHost.cs     Yerel VoxaServer.exe sürecini başlatır/durdurur (yalnız yerel sunucu modunda)
  Prefs.cs          Tercihler, varsayılan sunucu adresi, Loc.T(tr, en) çeviri yardımcısı
  PromptWindow.xaml(.cs) Küçük onay/istem penceresi
server/
  index.ts          Tüm backend (~2265 satır): şema, API, WS, ses sinyalleşmesi
  embedded.ts       OTOMATİK ÜRETİLİR (build-exe.ts). Elle düzenleme.
src/                React web istemcisi (kaynak)
scripts/
  build-exe.ts      Vite build → embedded.ts → release/Voxa.exe (bun compile)
  build-installer.ts Inno Setup ile release/VoxaSetup.exe üretir
  deploy-site.ts    GitHub Pages + Releases'e site ve setup yükler
  dev.ts            Geliştirme sunucusu
  VoxaDesktop.iss   Inno Setup betiği (kurulum adı: VoxaSetup.exe, sürüm 1.0.0)
  VoxaSetup.iss, gen-icon.ts, finish-desktop.ts  (eski/yardımcı betikler)
site/public/        İndirme sayfası (index.html, favicon.ico)
netlify/            Eski Netlify sitesi kalıntıları — DOKUNMA, kullanıcıya sor
assets/icon.ico     Uygulama simgesi
release/            Derleme çıktıları: Voxa.exe, VoxaSetup.exe
data/               Yerel geliştirme veritabanı (gitignore'da)
```

## 3. Gerekli araçlar (bu makinede kurulu)

- **Bun**: doğrudan `bun` yoksa `"$FREEBUFF_BUN"` kullan.
- **.NET 8 SDK** (WPF derlemesi, `dotnet publish`).
- **Inno Setup 6**: `%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe`.
- **flyctl**: `/c/Users/CAN/.fly/bin/flyctl`, `cancnsvr@gmail.com` hesabıyla giriş yapılmış.
- **GitHub kimlik bilgisi**: Windows kimlik bilgisi deposunda, kullanıcı `caynx`.
  Token'ı almak için: `printf 'protocol=https\nhost=github.com\n\n' | git credential fill`
  Token'ı sohbete yazma; proje kökünde `.github-token` dosyasına yaz, iş bitince sil.
  `.github-token` `.gitignore` içindedir.
- Netlify token'ı gerekirse Windows kimlik bilgisi/ortamdan alınır; sohbete yazma.

## 4. Derleme ve yayınlama

Derleme sırası önemlidir, çünkü masaüstü projesi `release/Voxa.exe` dosyasını `VoxaServer.exe` olarak gömer:

```bash
"$FREEBUFF_BUN" run build:exe        # 1) Web arayüzü + Voxa.exe (sunucu+gömülü UI)
"$FREEBUFF_BUN" run build:desktop    # 2) WPF tek dosya exe (publish)
"$FREEBUFF_BUN" run build:installer  # 3) release/VoxaSetup.exe
```

Masaüstü uygulamayı çalıştırmadan derlemek için: `bun run build:desktop`.
Geliştirme: `bun run dev:desktop` / `bun run desktop` (dotnet run) veya `bun run dev`.

Beklenen uyarılar (hata değil): CS9057 (OpenCvSharp.Analyzers), CS0618 (Opus eskidi).

### Sunucuyu yayınlama (Fly.io)

```bash
/c/Users/CAN/.fly/bin/flyctl deploy -a voxa-backend --remote-only
/c/Users/CAN/.fly/bin/flyctl logs -a voxa-backend
```

Kontrol: `https://voxa-backend.fly.dev/api/ping` → `{"app":"voxa","name":"Voxa"}`.
`/api/state` token'sız 401 döner.

### Siteyi ve kurulum dosyasını yayınlama (GitHub)

```bash
"$FREEBUFF_BUN" run deploy:site
```

- Depo: `https://github.com/caynx/voxa-download` (public, GitHub Pages kök dizinden yayında).
- İndirme sayfası: `https://caynx.github.io/voxa-download/`
- Kurulum bağlantısı: `https://github.com/caynx/voxa-download/releases/latest/download/VoxaSetup.exe`
- Tag: `v1.0.0`. Betik eski `VoxaSetup.exe` varlığını silip yenisini yükler.
- Token yoksa `.github-token` dosyasına koy (kullanıcıdan izin almadan push/deploy yapma;
  kullanıcı "yükle / github'a at" dediğinde serbest).

## 5. Sunucu mimarisi (`server/index.ts`)

- Veri dizini: `VOXA_DATA_DIR` → `ORBIT_DATA_DIR` → derlenmiş exe ise `%LOCALAPPDATA%\Voxa`,
  değilse proje `data/`. Veritabanı: `orbit.db` (SQLite, WAL). Yüklemeler: `uploads/`.
- Token: rastgele oturum token'ı, `sessions` tablosunda, `Authorization: Bearer <token>`.
  Şifreler `Bun.password.hash` (Argon2id) ile özetlenir. Düz şifre saklanmaz, geri alınamaz.
  Şifre en az 6, en çok 100 karakter.
- Tablolar: `users` (username, tag, display_name, password_hash, avatar_url, bio, accent),
  `sessions`, `friendships`, `friend_requests`, `servers`, `server_members`, `channels`,
  mesajlar, DM'ler, emojiler, okundu/typing vb.
- Kullanıcı kimliği: `@kullanıcıadı#etiket` (ör. `admin#7767`).
- API yolu `/api/...`, ayrıştırma `handleApi` içinde (satır ~1323). Bölümler:
  - masaüstü yaşam döngüsü: `POST /api/shutdown`, `/api/window-closed`, `/api/window-open`
    (yalnız 127.0.0.1 isteklerine açık),
  - `auth`: `register`, `login` (`POST /api/auth/register`, `/api/auth/login`),
  - `state`, `me`, `upload`,
  - `users/search`,
  - `friends` (liste, istek gönderme/yanıtlama/silme, arkadaş silme),
  - `dms`, `channels/:id/messages`, `messages/:id`,
  - `servers` (oluşturma, katılma, üye/rol işlemleri, davet kodları),
  - `channels`, `emojis/:id`.
- Gerçek zamanlı: `GET /ws?token=...` WebSocket. Mesajlar: sohbet olayları, typing, ses
  durumu, sesli kanal/ses paketleri, arama (call) katılma/medya/sinyal/ayrılma.
- Sesli sohbet ve ekran paylaşımı WebRTC ile eşten eşe (P2P) yapılır; sunucu yalnız sinyalleşme
  ve yazışma taşır. Ses Opus (Concentus C#), cihazlar NAudio; ekran/görüntü OpenCvSharp4.
- Güvenlik başlıkları `applySecurityHeaders` ile eklenir.
- Web arayüzü: `embedded.ts` içindeki base64 dosyalar; `dist/` yoksa gömülü kopya sunulur.
  `/uploads/...` yüklemeleri sunulur, `/api` ve `/ws` dışındaki GET yolları `index.html`'e düşer.
- Yerel masaüstü modu: `Prefs.UsesLocalServer` yalnız `ServerUrl` tam olarak
  `http://127.0.0.1:3001` ise true olur. Bu modda `ServerHost` içindeki `VoxaServer.exe` başlatılır
  ve tepsi kapanınca `/api/shutdown` çağrılır.

## 6. Masaüstü istemci (WPF) özeti

- `Prefs.cs`: ayarlar `%LOCALAPPDATA%\Voxa\native-settings.json` dosyasında. Alanlar: Token,
  LastUsername, Lang (`tr`/`en`), CompactMessages, MessageTextSize, NotificationSound, UiSounds,
  DesktopNotifications, KeepRunning, ServerUrl, VoiceInputDevice, VoiceOutputDevice, OutputVolume.
  **`DefaultServerUrl = "https://voxa-backend.fly.dev"`**. `ServerUrl` boşsa ortak sunucu kullanılır.
- `Api.cs`: `Prefs.BaseUrl` + yol, Bearer token. 401 gelirse `OnUnauthorized` tetiklenir.
- `Realtime.cs`: `ws://` / `wss://` + `Prefs.BaseUrl` + `/ws?token=...`; metin (JSON) ve ikili
  (ses) çerçeveler.
- `MainWindow.xaml.cs`: pencere, tepsi simgesi, "arka planda çalış" davranışı (`KeepRunning`),
  oturum yönetimi, açılışta `ServerHost.EnsureAsync()`.
- `MainView.xaml(.cs)`: ana sohbet arayüzü (en büyük dosya, ~1700 satır). Panel sürükleme ve
  ses efektleri burada.
- `Sounds.cs`: UIKit sesleri kodla sentezlenir (NAudio ile çalınır). Bildirim sesi
  `NotificationSound` tercihine, diğer arayüz sesleri `UiSounds` tercihine bağlıdır.
- `SettingsWindow`: dil, ses, bildirim, tercihler, mikrofon/hoparlör, sunucu adresi.
  Sunucu adresini değiştirmek uygulamayı yeniden başlatır (`RestartBtn_Click`).
- Tüm metinler `Loc.T("Türkçe", "English")` ile iki dilli tutulur. Yeni metin eklerken iki dilde yaz.

## 7. Bilinen durum ve sorunlar

- **Ortak sunucu varsayılanı**: 20 Aralık 2026'da masaüstü varsayılanı `https://voxa-backend.fly.dev`
  yapıldı. Eskiden her kurulum kendi yerel sunucusuna (127.0.0.1:3001) bağlanıyordu ve
  arkadaşlık istekleri karşı tarafa ulaşmıyordu. Bu düzeltildi.
- **Hesaplar taşınmadı**: Eski yerel hesaplar `%LOCALAPPDATA%\Voxa\orbit.db` içinde kalır
  (ör. `admin#7767`, `can#3528`, `deniz#4146` ve test hesapları). Ortak sunucuda ayrı veritabanı
  vardır; kullanıcılar orada yeniden kayıt olmalıdır. Eski hesapların verilerini ortak sunucuya
  taşıma işi yapılmadı; istenirse ayrı iş olarak ele alınmalı.
- **admin şifresi**: Yerel `admin#7767` hesabının şifresi Argon2id özeti olarak saklıdır,
  okunamaz. Kullanıcı sordu; şifre sıfırlama teklif edildi, onay bekleniyor. Onay olmadan
  veritabanında değişiklik yapma.
- **20 Aralık sürümü**: `release/Voxa.exe` ve `release/VoxaSetup.exe` (20.12.2026 11:02),
  GitHub'a yüklendi; Fly sunucusu güncel `server/index.ts` ile yeniden deploy edildi.
  Arayüz açılıp gözle test edilmedi (yalnız derleme + API testi yapıldı).
- **Beklenen kullanıcı testi**: Kullanıcı ve arkadaşı yeni setup'ı kurup ortak sunucuda yeniden
  kayıt olacak, `@kullanıcı#etiket` ile arkadaş ekleyecek.
- Arkadaşlık akışı geçici sunucuda (PORT=3911, geçici veri dizini) iki hesapla test edildi:
  register 201, request 201 (`pending`), aynı istek 409, gelen istek 1, accept 200, liste doğru.
  Geçici dosyalar silindi.
- **Netlify**: Eski Netlify sitesi hâlâ duruyor olabilir. Silme/pasifleştirme için kullanıcı onayı
  gerekir. Netlify'da değişiklik yapmadan önce sor.
- **Electron**: `electron/`, `package.json` içindeki `build` alanı eski Electron paketlemesine
  aittir. Asıl masaüstü uygulaması WPF'tir. Yeni işlerde Electron'u kullanma.
- `src/` (React web arayüzü) hâlâ masaüstünde gömülü arayüz kaynağıdır; WPF istemci API'yi
  doğrudan kullanır. Web istemcisinde arayüz değişikliği yaparsan `build:exe` gerekir.

## 8. Çalışma kuralları (önceki oturumlardan)

- Kullanıcıya Türkçe, kısa ve net yanıt ver. Arayüz metinleri TR/EN iki dilli olsun.
- Native WPF uygulaması isteniyor; web/Electron'a çevirme.
- Kırmızı tema korunacak; Discord düzeni referans, renkler Voxa'nın kendi kırmızı tonları.
- Sunucular `127.0.0.1` üzerinde dinlenir (dışa açılacaksa Fly).
- Kullanıcı açıkça istemeden git push, deploy, publish, veritabanı verisi değiştirme yapma.
  "setup'ı GitHub'a at" gibi istekler yükleme için izin sayılır.
- Token ve parolaları sohbete yazma. Geçici token dosyalarını iş bitince sil.
- Proje klasörü dışına çıkma; kullanıcının makinesindeki uygulamaları kafasına göre
  kapatma/açma.
- Her istekte sadece isteneni yap; fazladan özellik ekleme. (Gereksiz test dosyası, README vb.
  oluşturma.)
- Arka plan komutları ve Windows notları: terminal Git Bash'tir; PowerShell gerekiyorsa `.ps1`
  dosyasına yaz ve `powershell.exe -NoProfile -ExecutionPolicy Bypass -File` ile çalıştır.

## 9. Hızlı doğrulama komutları

```bash
# Sunucu ayakta mı?
curl -s https://voxa-backend.fly.dev/api/ping

# Kurulum bağlantısı çalışıyor mu? (boyut ~172 MB)
curl -sI -L https://github.com/caynx/voxa-download/releases/latest/download/VoxaSetup.exe | grep -i content-length

# Yerel sunucuyu dene (ayrı veri dizini ile):
PORT=3911 ORBIT_DATA_DIR="$TEMP/voxa-test" "$FREEBUFF_BUN" server/index.ts

# WPF derleme (hata kontrolü):
dotnet publish desktop/Voxa.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -p:DebugType=none -o desktop/bin/Release/net8.0-windows/win-x64/publish
```
