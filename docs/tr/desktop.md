# Banana Studio kurulumu ve kullanımı

[Ana sayfa](README.md) · [English](../en/desktop.md) · [Kullanım](guide.md) · [Anahtarlar](models.md)

## Mac: indir ve aç

Mevcut sürüm **v0.1.2**, gereken sistem **macOS 13.5 veya sonrası**. Çalışma ortamı pakete dahildir; Node.js, Supabase, Vercel veya veritabanı kurmazsın.

1. Apple menüsünden **Bu Mac Hakkında / About This Mac** bölümünü aç. **Çip: Apple M…** yazıyorsa Apple Silicon; **Intel** yazıyorsa Intel indir.
2. Uygun dosyayı seç:

   | Mac | İndirme |
   | --- | --- |
   | Apple Silicon — M1 ve yenileri | [Banana-Studio-0.1.2-macos-arm64.zip](https://github.com/orkunisitmak/banana-studio/releases/download/v0.1.2/Banana-Studio-0.1.2-macos-arm64.zip) |
   | Intel | [Banana-Studio-0.1.2-macos-x64.zip](https://github.com/orkunisitmak/banana-studio/releases/download/v0.1.2/Banana-Studio-0.1.2-macos-x64.zip) |

3. Zip'e çift tıkla, **Banana Studio.app** dosyasını **Applications / Uygulamalar** klasörüne taşı ve oradan aç.
4. Bu topluluk paketleri Apple tarafından notarize edilmemiştir. İlk açma denemesinden sonra macOS engellerse **Sistem Ayarları → Gizlilik ve Güvenlik → Yine de Aç / Open Anyway** bölümünden yalnızca Banana Studio için izin ver ve sistemin onayını tamamla. [Apple'ın rehberini izle](https://support.apple.com/102445); sistem genelindeki korumaları açık tut.
5. Yerel galeri açılır. Google ile giriş veya Banana Studio hesabı gerekmez.

**Kontrol:** üstte **Local workspace · This computer**, boş galeri ve üretim kontrollerini görmelisin. Uygulamayı kullanmak için GitHub'ın **Source code** zip'ini değil, işlemcine uygun uygulama zip'ini indir.

## Gereken anahtarları ekle

1. Üstteki **Provider keys** düğmesini veya Mac menüsündeki **Banana Studio → Provider API Keys…** seçeneğini aç.
2. [Sağlayıcı bağlantılarından](models.md) kullanacağın serviste anahtar oluştur. Servisin ödeme veya model erişimi açmanı istemesi mümkündür.
3. Anahtarı ilgili kutuya yapıştır ve **Save** seç. Anahtarı üretim promptuna yazma.
4. **AI settings → Provider routing** içinde kullanacağın her model için anahtarını kaydettiğin sağlayıcıyı seç. Görsel ve metin modellerinin rotaları ayrıdır.

[Güncel model listesini](models.md) içeren paketlerde tek bir fal.ai anahtarı, MAGI-2 dışındaki varsayılan görsel, yaratıcı metin ve video rotalarına yeter. MAGI-2 için EvoLink gerekir. **Muse Video 2** yalnızca fal.ai üzerinden çalışır. Kurduğun pakette modeller farklıysa o sürümün yayın notlarını kontrol et.

Görsel **Enhance** (galeri dahil), video **Enhance** ve **Brainstorm** varsayılan olarak **GPT-6.3 Astra / High** kullanır. Yalnızca OpenAI ile görsel üretip bu araçları kullanacaksan Sunburst ve Astra için OpenAI rotasını ayrı ayrı seç. GPT-6.2 Sol gibi başka bir metin modeli kullanmak istersen onun rotasını ayarla ve **AI Text Model** bölümünde ilgili araç için o modeli seç. Promptu doğrudan da yazabilirsin.

**Kontrol:** yeniden açınca kayıtlı alan **Saved in Keychain** yazar. Boş bıraktığın alan mevcut anahtarı korur; **Remove** yalnızca o sağlayıcının kayıtlı anahtarını siler. Anahtarlar macOS Anahtar Zinciri'ndedir; Banana Studio bulut hesabına gönderilmez.

## Kaydet, yedekle ve güncelle

| Ne? | Nerede / nasıl? |
| --- | --- |
| Galeri, klasörler, referanslar, şablonlar ve iş kayıtları | `~/Library/Application Support/Banana Studio/` içindeki SQLite veritabanı ve medya dosyaları |
| API anahtarları | Galeriden ve uygulama paketinden ayrı olarak macOS Anahtar Zinciri'nde |
| Veri klasörünü bulmak | **File → Open Local Data Folder** |
| Sonucu dışarı almak | Galeriden indir |
| Alanı yedeklemek | Uygulamayı kapat, veri klasörünün tamamını yedekle. Veritabanının yanında medya dosyalarını da dahil et. |
| Uygulamayı güncellemek | Sparkle imzalı GitHub akışını kontrol eder. Elle kontrol için **Banana Studio → Check for Updates…**. |

Üretim sırasında uygulamayı açık tut; pencereyi küçültebilirsin. Kapatmadan veya güncellemeden önce işleri bitir. Uygulama, akışın ve güncelleme arşivinin imzasını açmadan önce doğrular. Çalışma alanın ve Anahtar Zinciri kayıtların paketin dışındadır; güncellemede korunur. Topluluk sürümü güncellendiğinde macOS yeniden Anahtar Zinciri erişimi isteyebilir; isteğin Banana Studio'ya ait olduğunu kontrol et.

Yerel veritabanı ayrıca şifrelenmez; dosyaları Mac hesap güvenliği, FileVault ve yedek ayarların korur. Uygulamayı yeniden kurmak galeri yedeği değildir. Yapay zekâ üretiminde seçtiğin prompt ve referanslar ilgili sağlayıcıya gönderilir. [Veri politikası](../../SECURITY.md).

## Windows: indir ve aç

1. 64-bit Intel/AMD işlemcili Windows 10/11 için [Banana-Studio-0.1.2-windows-x64.zip](https://github.com/orkunisitmak/banana-studio/releases/download/v0.1.2/Banana-Studio-0.1.2-windows-x64.zip) indir.
2. **Tümünü ayıkla** seç. Çıkan **Banana Studio** klasörünü bütün olarak tut; zip içinden çalıştırma, yalnızca `.exe` dosyasını taşıma.
3. **BananaStudio.exe** aç. Node.js, .NET ve yerel veritabanı dahildir. Microsoft **Edge WebView2 Runtime** gerekir; Windows 10/11'de genellikle bulunur. Eksik olduğu belirtilirse [Microsoft'tan](https://developer.microsoft.com/microsoft-edge/webview2/) kur.
4. **Provider keys** veya **File → Provider API Keys…** ile gereken anahtarları ekle. Anahtarlar **Windows Credential Manager** içinde saklanır. Supabase, Google girişi veya sunucu kurulumu gerekmez.
5. Mac ile aynı Library, galeri, preview, görsel/video üretimi ve edit kontrollerini kullan.

Güncel yayın otomasyonunun ürettiği sürümler **Authenticode ile imzalanır ve zaman damgası eklenir**; yayın doğrulaması imzasız, süresi dolmuş veya yanlış zaman damgalı çalıştırılabilir dosyaları reddeder ve yayıncı kimliğini doğrular. Çalıştırılabilir dosyanın **Özellikler → Dijital İmzalar** sekmesini `windows-update-manifest.json` içindeki yayıncıyla karşılaştır. Yukarıdaki 0.1.2 indirmesi gibi eski topluluk arşivleri imzasızdır ve Windows tanınmayan yayıncı uyarısı gösterebilir. Yalnızca bu reponun Releases bölümünden gelen arşivleri kullan; yayınlanan Authenticode imzasını, imzalı güncelleme manifestini ve SHA-256 değerini doğrula. Windows güvenliğini kapatma, başka kaynaktan paket kullanma.

Galeri `%LOCALAPPDATA%\Banana Studio\` içindedir; **File → Open Local Data Folder** ile aç. Yedeklemeden önce uygulamayı kapat ve tüm klasörü yedekle. Anahtarlar Credential Manager'da ayrı tutulur. **File → Check for Updates…** Ed25519 imzalı güncelleme manifestini indirir; imzayı, geçerlilik süresini, artan sürüm/dizi değerini ve yayıncı bilgisini doğrular. Güncelleme varsa arşivi indirir, SHA-256 değerini doğrular ve `BananaStudio.exe` ile yük verisi üst verisinin Authenticode imzasını doğruladıktan sonra `%LOCALAPPDATA%\Banana Studio\updates\<version>` altına ayıklar. İmzasız, süresi dolmuş, yanlış zaman damgalı, uyuşmayan veya geri alma denemesi olan paketler kurulmadan önce reddedilir. Kurulum yine elle yapılır: uygulamayı kapat ve uygulama klasörünü doğrulanmış klasörle değiştir. Galeri ve anahtarlar uygulama klasörünün dışında kalır. İmzalı manifest yoksa veya doğrulama başarısız olursa uygulama güncellemeyi reddeder ve GitHub Releases üzerinden elle indirme önerir; kullanmadan önce çalıştırılabilir dosyanın Dijital İmzalarını ve yayınlanan SHA-256 değerini doğrula. SHA-256 tek başına yayıncıyı kanıtlamaz.

Mac ve Windows aynı React arayüzünü ve SQLite çalışma alanını kullanır. Yerel menüler, dosya seçiciler ve anahtar saklama yöntemi işletim sistemine uygundur. Windows paketine Windows CI üzerinde derleme, Credential Manager ve korumalı edit entegrasyon testleri uygulanır; tam yayın kabulü için etkileşimli Windows UI testi de gerekir. [Platform karşılaştırması ve kısayollar](desktop-parity.md).

## Sık karşılaşılan durumlar

| Durum | Kontrol et |
| --- | --- |
| Mac uygulamayı açmıyor | Doğru işlemci paketini indir, Uygulamalar'a taşı, yukarıdaki uygulamaya özel Yine de Aç adımını izle. |
| Sağlayıcı ayarlanmamış hatası | Seçili sağlayıcının anahtarını ekle veya anahtarı bulunan desteklenen bir sağlayıcı seç. Örneğin Gemini anahtarı Nano'yu Google Gemini üzerinden çalıştırabilir, fal.ai üzerinden çalıştıramaz. |
| Görsel üretildi ama Brainstorm çalışmıyor | Görsel ve metin modelleri farklı servis kullanabilir; **AI settings** bölümüne bak. |
| Anahtar kayıtlı ama istek reddediliyor | Sağlayıcı bakiyesini, ödeme ayarını, model erişimini, limitleri ve hata metnini kontrol et. |
| Webdeki galeri burada görünmüyor | Mac ve web alanları ayrı veri tutar. |
| Kaynak kod zip'ini indirdin | [Yayın sayfasındaki](https://github.com/orkunisitmak/banana-studio/releases/latest) işlemcine uygun uygulama zip'ini indir. |

Geliştiriciler: [geliştirme paketi oluşturma](development.md#mac-uygulamasını-derle). Yayın sorumluları: [imzalı yayın prosedürü](../RELEASING.md).
