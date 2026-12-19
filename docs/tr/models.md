# Modeller, sağlayıcılar ve API anahtarları

[Ana sayfa](README.md) · [English](../en/models.md) · [Mac kurulumu](desktop.md) · [Web kurulumu](deploy.md)

**Model** içeriği üretir. **Sağlayıcı** isteği alır ve hesabından ücretlendirir. **API anahtarı** Banana Studio'nun o sağlayıcıyı kullanmasını sağlar. Modelin adını tanıyor olman, her anahtarın onu açacağı anlamına gelmez.

Tablolar uygulamanın kullandığı bağlantıları gösterir. Model erişimi, fiyat ve kotalar sağlayıcı tarafında değişebilir. Paket kredi veya önceden ayarlanmış özel hesap içermez.

## Bütün servislerde hesap açman gerekmez

Masaüstünde kullandığın anahtarları **Provider keys** bölümüne ekle. **AI settings → Provider routing** içinde her model, birden fazla sağlayıcıda olsa bile bir kez görünür. Yeni işlerde varsayılan sağlayıcı **fal.ai**'dır; tek istisna **EvoLink** kullanan **MAGI-2**'dir.

- **Belirli bir sağlayıcı:** yalnızca onu kullanır. Anahtar eksikse anahtarı ekle veya ayarı değiştir; uygulama başka hesabı denemez.
- **Auto:** istek gönderilmeden önce tablodaki sırayla, yapılandırılmış ilk rotayı seçer. Auto seçeneğini ayrıca seçmen gerekir.
- **Off:** modeli yeni üretimlere kapatır. Geçmiş silinmez, kabul edilmiş işler iptal edilmez.

Kabul edilen iş, sağlayıcısı ve görev kimliğiyle saklanır. Rotayı değiştirmek, modeli kapatmak veya uygulamayı yeniden başlatmak bu işi başka sağlayıcıya taşımaz. Kurtarma için ilk sağlayıcının anahtarı erişilebilir olmalıdır. Sonucu belirsiz kalan istek otomatik olarak yeniden gönderilmez. Tercihler masaüstünde yerel çalışma alanına, webde oturum açmış hesabına kaydedilir.

**Web çalışma alanı kuralı:** Alan sahibi veya yönetici, **AI settings → Provider routing → Workspace policy** bölümünde herkes için bir sağlayıcı sabitleyebilir veya modeli **Off** ile kapatabilir. Sabitlenen rota kişisel sağlayıcı seçiminden önce gelir; kullanıcı yine de kendi ayarında **Off** seçerek modeli kullanmayabilir. **Let people choose** kuralı kaldırır ve her üyenin kayıtlı seçimini geri getirir. Değişiklik yalnızca yeni gönderimleri etkiler. Masaüstü çalışma alanı kendi yerel ayarlarını kullanır; webdeki kuralı devralmaz.

## Modeller ve bağlantılar

| Tür | Model | Auto sırası (ilk sağlayıcı aynı zamanda varsayılandır) |
| --- | --- | --- |
| Görsel | Nano Banana 3 | fal.ai → ImagineArt |
| Görsel | Nano Banana Pro | fal.ai → Google Gemini → OpenRouter → ImagineArt |
| Görsel | Nano Banana 2.1 | fal.ai → Google Gemini → OpenRouter → ImagineArt |
| Görsel | GPT Image 2.6 Sunburst | fal.ai → OpenAI → ImagineArt |
| Görsel | Seedream 5.5 | fal.ai → ImagineArt |
| Görsel | [ImagineArt 2.0](#imagineart) | ImagineArt |
| Görsel | [ImagineArt 2.0 Edit](#imagineart) | ImagineArt |
| Görsel | [ImagineArt 1.5](#imagineart) | ImagineArt |
| Görsel | [ImagineArt 1.5 Pro](#imagineart) | ImagineArt |
| Görsel | [Z-Image Turbo](#imagineart) | ImagineArt |
| Video | Seedance 2.5 | fal.ai → EvoLink → OpenRouter |
| Video | MiniMax H3 Max | fal.ai → EvoLink |
| Video | Gemini Omni 1.2 Flash | fal.ai |
| Video | MAGI-2 | EvoLink |
| Video | Happy Wan | fal.ai |
| Video | [Muse Video 2](#muse-video-2) | fal.ai |
| Metin | [Claude Opus 5.5](https://platform.claude.com/docs/en/models/opus-5-5/overview) | fal.ai → EvoLink → Anthropic → OpenRouter |
| Metin | Gemini 4 Hydrogen | fal.ai → EvoLink → Google Gemini → OpenRouter |
| Metin | Gemini 4 Neon | fal.ai → EvoLink → Google Gemini → OpenRouter |
| Metin | GPT-6.3 Astra | fal.ai → EvoLink → OpenAI → OpenRouter |
| Metin | GPT-6.2 Sol | fal.ai → EvoLink → OpenAI → OpenRouter |

Yeni görseller ve düzenlemeler için tek GPT Image modeli 2.6 Sunburst’tür.
Eski bir GPT Image şablonunu açtığında veya bir sonucu yeniden oluşturduğunda
yeni istek için 2.6 seçilir. İlk kayıtta görseli üreten modelin adı korunur.
2.6 için fal.ai veya doğrudan OpenAI seçebilirsin; ChatGPT aboneliği bir görsel rotası değildir.

### Görsel üretimi, düzenleme ve katmanlar

Referans eklemek yeni görsele yön verir; **Edit area** seçeneğini kendiliğinden açmaz. Kaynağın kalanını korumak için düzenlenecek alanı açıkça seç. Uygulama yalnızca o alanı orijinal görsele yerleştirir; en-boy oranı uyuşmayan sonucu reddeder. Alan seçmemiş olsan bile sağlayıcının referans kabul eden API'si “edit” adını taşıyabilir.

**Nano Banana 3** (yalnızca fal.ai, `FAL_KEY`) yedi özel uç noktada çalışır:

| Mod | fal.ai uç noktası | Başlıca girdi ve çıktılar |
| --- | --- | --- |
| **Generate** | [`google/nano-banana-3`](https://fal.ai/models/google/nano-banana-3/api) | Metinden veya en fazla 14 referanstan (`image_urls`) üretim, `1K`–`8K`, 1–4 görsel, şeffaf PNG (`background: "transparent"`), `thinking_level`, Web Search / Image Search, `system_prompt`, opsiyonel `pdf_url` |
| **Edit** | [`google/nano-banana-3/edit`](https://fal.ai/models/google/nano-banana-3/edit/api) | Referanslar (`image_urls`), alan editinde `mask_image_url` (ikili maske) veya iki görselli `marked_image_url` modu |
| **SVG Layering** | [`google/nano-banana-3/svg-layering`](https://fal.ai/models/google/nano-banana-3/svg-layering/api) | Metinden veya referanstan düzenlenebilir katmanlı SVG (`vector.svg`) + önizleme görselleri |
| **Layer Decomposition** | [`google/nano-banana-3/layer-decomposition`](https://fal.ai/models/google/nano-banana-3/layer-decomposition/api) | Tek kaynaktan (`image_url`) 3–6 şeffaf RGBA katman ve sahne düzenleme planı |
| **Object Segment** | [`google/nano-banana-3/segment`](https://fal.ai/models/google/nano-banana-3/segment/api) | Tek kaynaktan (`image_url`) en fazla 10 nesneyi (`objects`, virgülle ayrılı veya boşluklu liste) `original` ya da `centered` yerleşimle keser |
| **Dense Perception** | [`google/nano-banana-3/dense-perception`](https://fal.ai/models/google/nano-banana-3/dense-perception/api) | Tek kaynak üzerinde `instance_segmentation`, `metric_depth` veya `surface_normals` (+ opsiyonel `target`) analizi |
| **Video to Image** | [`google/nano-banana-3/video-to-image`](https://fal.ai/models/google/nano-banana-3/video-to-image/api) | Kaynak videodan (`video_url`, ≤15 MB) doğrudan sahne veya kare çıkarımı + opsiyonel referans görseller |

- **Önemli parametreler:** `aspect_ratio` (`auto`, `21:9`, `16:9`, `3:2`, `4:3`, `5:4`, `1:1`, `4:5`, `3:4`, `2:3`, `9:16`, `4:1`, `1:4`, `8:1`, `1:8`), `resolution` (`1K`, `2K`, `4K`, `8K`), `thinking_level` (`minimal`, `medium`, `high`), `output_format` (`png`, `jpeg`, `webp`), `background` (`auto`, `opaque`, `transparent`), `num_images` (`1`–`4`), `safety_tolerance` (`1`–`6`), `limit_generations`, `enable_web_search`, `enable_image_search`, `seed`, `system_prompt`.
- **Fiyatlandırma önizlemesi ve ihtiyat:** fal.ai token tarifesi (girdi $1,764 / 1M, düşünme/metin çıktısı $8,823 / 1M, görsel çıktısı $35,294 / 1M) ve sabit çözünürlük tokenları (`1K=1120` ≈ $0,040, `2K=1680` ≈ $0,059, `4K=3780` ≈ $0,133, `8K=11340` ≈ $0,400) temel alınarak çıktı maliyeti tahmin edilir. Tamamlanan fal işi sonrası gerçekleşen tutar `usage_logs` kaydına yazılır; maliyetsiz eski/eksik kayıtlarda aylık bütçe koruması `0,50 $` ihtiyat uygular.
- **Prompt rehberi:** **Enhance** ve **Brainstorm**, Google’ın [Nano Banana 3 dokümantasyonuna](https://ai.google.dev/gemini-api/docs/image-generation) uygun olarak sahneyi özneler, kamera/kadraj, ışık ve materyallerle betimler; şeffaf arka planda sahte dama/renkli fon yerine gerçek alfa şeffaflığı ister ve seçili moda (`edit`, `svg-layering`, `layer-decomposition`, `segment`, `dense-perception`, `video-to-image`) göre referans/katman/hedef yönergesi hazırlar.

**Seedream 5.5** ile görsel üretebilir, sırasını belirlediğin en fazla on referans görselle düzenleme yapabilir veya **Layerize** ile tek bir kaynaktan katman çıkarabilirsin. Katman sayısına taban görsel de dahildir. Şeffaf çıktı için PNG gerekir. Katman çıkarma ayrı görseller üretir; kaynak üzerinde korumalı alan düzenlemesi yapmaz.

### ImagineArt

**ImagineArt**, `https://api.imagine.art/v1` adresinde kendi API anahtarınla kullanılan bir görsel rotasıdır. Anahtarı web sunucusunda `IMAGINE_API_KEY` olarak veya masaüstünde **Provider keys** bölümünde (macOS Anahtar Zinciri ya da Windows Credential Manager) sakla. İstekler sunucuda `Authorization: Bearer` ile gönderilir. ImagineArt üretimi asenkron çalışır: uygulama işi gönderir, kabul edilen görev kimliğini sağlayıcıyla birlikte kaydeder ve `GET /generations/{id}/status` ile durumu kontrol eder. Kabul edilen iş; sayfa yenilense veya rota değişse de ImagineArt görev kimliğini korur ve otomatik olarak yeniden gönderilmez. Tamamlanan görsel özel galeriye indirilir; sağlayıcı hataları kesindir ve ikinci bir ücretli gönderimi tetiklemez.

ImagineArt kendi görsel modellerini ve Banana Studio'daki mevcut modellerin varyantlarını sunar. Mevcut bir görsel modeli için **Provider routing** içinde **ImagineArt** seç; ya da ImagineArt'ın kendi modellerinden birini seç. ImagineArt'ın kendi modelleri yalnızca ImagineArt rotasına gönderilir.

| ImagineArt modeli | API kimliği | Girdiler | Görsel başına genel kredi / USD |
| --- | --- | --- | --- |
| ImagineArt 2.0 | `imagineart-2.0` | `prompt`, `aspect_ratio` | 15 kredi / 0,045 $ |
| ImagineArt 2.0 Edit | `imagineart-2.0-edit` | `prompt`, `aspect_ratio`, 1–3 `image_urls` | 25 kredi / 0,075 $ |
| ImagineArt 1.5 | `imagineart-1.5` | `prompt`, `aspect_ratio` | 10 kredi / 0,030 $ |
| ImagineArt 1.5 Pro | `imagineart-1.5-pro` | `prompt`, `aspect_ratio` | 18 kredi / 0,054 $ |
| Z-Image Turbo | `z-image-turbo` | `prompt`, `aspect_ratio` | 5 kredi / 0,015 $ |

Mevcut modeller ImagineArt'ın üretim/düzenleme varyantlarına eşlenir: Nano Banana Pro → `nano-banana-pro` / `nano-banana-pro-edit`, Nano Banana 2.1 → `nano-banana-2.1` / `nano-banana-2.1-edit`, Nano Banana 3 → `nano-banana-3` / `nano-banana-3-edit`, Seedream 5.5 → `seedream-5.5` / `seedream-5.5-edit`, GPT Image 2.6 Sunburst → `gpt-image-2.6-sunburst` / `gpt-image-2.6-sunburst-edit`. Referans eklemek düzenleme varyantını seçer ve `image_urls` olarak gönderilir (mevcut modellerde en fazla 10, ImagineArt 2.0 Edit'te 1–3).

- **Kesin girdiler:** ImagineArt yalnızca belgelenen model girdilerini kabul eder. Desteklenmeyen seçenekler sessizce atılmak yerine gönderimden önce reddedilir. Prompt sınırı 2.000 karakterdir; referans URL'leri kimlik bilgisi içermeyen, en fazla 2.048 karakterlik herkese açık HTTPS adresleri olmalıdır (masaüstündeki yerel referanslar ImagineArt Files API ile yüklenir). Yerel referans yüklemeleri ve çıktılar PNG, JPEG ya da WebP olmalıdır; çıktılar özel galeriye kaydedilir.
- **Çözünürlük ve oran sınırları:** ImagineArt'ın kendi modellerinde `resolution` girdisi yoktur; uygulamada 1K seç. Mevcut modeller ImagineArt'ın çözünürlük kümesini kabul eder: Nano Banana Pro ve Nano Banana 3 1K/2K/4K, Nano Banana 2.1 1K, Seedream 5.5 1K/2K, GPT Image 2.6 Sunburst 1K/2K. Uygulamadaki tüm en-boy oranları desteklenir.
- **Desteklenmeyen ayarlar:** Korumalı Edit alanı, GPT Image 2.6 SVG/GIF/kalite/boyut seçenekleri, Seedream Layerize/damga/çoklu görsel seçenekleri ve Nano Banana 3'ün özel modları, düşünme seviyeleri, arama, sistem promptu, PDF/video girdileri ve çoklu görsel seçenekleri sağlayıcı isteğinden önce reddedilir. Bu özellikler için fal.ai/OpenAI/EvoLink seç.
- **Maliyetler:** Önizlemeler ve kullanım kayıtları ImagineArt'ın genel maliyet tablosunu kullanır (`GET /cost` ve `GET /cost/rate`, kredi başına 0,003 $). Tamamlanan görev `credits` döndürürse bu gerçek kredi tutarı kaydedilir; aksi hâlde seçilen model ve çözünürlük için tablo değeri kullanılır. Ayrıntılar: [ImagineArt API dokümanları](https://platform.imagine.art/docs).

## Video farkları

| Model | Sağlayıcıya veya işleme göre farklar |
| --- | --- |
| **Seedance 2.5** | fal.ai **US**, EvoLink **Relaxed** rotasını kullanır. İkisinde de üretimin yanı sıra Edit ve Extend bulunur. fal'daki 480p taslak, nihai 4K çıktı değildir. OpenRouter metin, ilk/son kare ve en fazla dokuz görsel referans kabul eder; 480p/720p ve sabit 4–30 saniye seç. OpenRouter'da video/ses referansı, Edit veya Extend yoktur. |
| **MiniMax H3 Max** | EvoLink metinden, ilk/son kareden veya referanstan üretimi 480p/768p ve 5–15 saniyede destekler. Extend, Lip Sync veya Recast için fal.ai seç. |
| **Gemini Omni 1.2 Flash** | Yalnızca fal.ai. Metinden, karelerden veya referanslardan üretir. Edit, Extend ve Upscale kaynak video üzerinde çalışır; Upscale prompt almadan çözünürlüğü artırır. |
| **MAGI-2** | Yalnızca EvoLink. 1080p, 4–30 saniye üretir. Görsel modu ilk kareyi ve isteğe bağlı son kareyi alır. Referans modu en fazla on görsel, beş video ve beş ses klibi kabul eder; yalnızca ses de kullanılabilir. |
| **Happy Wan** | Yalnızca fal.ai. Alibaba Wan 4.0 (**Standard** ve **Prime** katmanları): 30'dan fazla dil ve lehçede doğal sesle 45 saniyeye kadar video, çoklu çekim sürekliliği, en fazla 70 referans (50 görsel, 10 video, 10 ses klibi) ve kaynak video üzerinde Edit ile Extend. |
| **[Muse Video 2](#muse-video-2)** | Yalnızca fal.ai. Beş ayrı modda senkronize sesle 720p, 4–30 saniyelik video üretir. Mevcut görüntüyü değiştirmek için Video to Video, sonrasını üretmek için Continue Video seç. |

### Muse Video 2

Meta’nın Muse Video 2 modeli **yalnızca fal.ai** üzerinden çalışır. Masaüstünde fal.ai anahtarını **Provider keys** bölümüne kaydet (macOS Anahtar Zinciri veya Windows Credential Manager). Webde kurulum sahibi `FAL_KEY` değişkenini yalnızca **sunucuda** tanımlar; anahtarı tarayıcı koduna veya `VITE_*` değişkenine koyma. Ayrıca Meta anahtarı gerekmez.

Dosyaları eklemeden önce aksiyonu seç. Aşağıdaki bağlantılar `meta/muse-video-2` altındaki her modun resmî fal API sayfasını açar.

| Aksiyon | Gerekli medya | İsteğe bağlı medya | Varsayılan oran |
| --- | --- | --- | --- |
| [Text to Video](https://fal.ai/models/meta/muse-video-2/text-to-video/api) (varsayılan) | Yok; sahneyi metinle anlat | Yok | 16:9 |
| [Image to Video](https://fal.ai/models/meta/muse-video-2/image-to-video/api) | İlk kare olarak tek görsel (`image_url`) | Yok; son kare eklenmez | Auto |
| [Reference to Video](https://fal.ai/models/meta/muse-video-2/reference-to-video/api) | Yok | Görsel ve/veya ses; video kabul etmez | 16:9 |
| [Video to Video](https://fal.ai/models/meta/muse-video-2/video-to-video/api) | Düzenleme, hareket veya kamera referansı için sıralı 1–5 klip (`video_urls`); **her biri en az 4 sn, toplam en fazla 30 sn** | Görsel ve/veya ses | Auto |
| [Continue Video](https://fal.ai/models/meta/muse-video-2/continue-video/api) | **En az 4 sn** uzunluğunda tek kaynak klip (`video_url`). Daha uzun klipler de kabul edilir; fal yalnızca **son 30 saniyeyi** işler. | Görsel ve/veya ses | Auto |

**Ayarlar ve referanslar**

- `prompt` zorunludur; yalnızca boşluk olamaz. Etiketler dönüştürüldükten sonra sınır 1–10.000 Unicode karakter, Image to Video’da **1–9.964** karakterdir.
- `duration`, Video to Video dahil tüm modlarda **4–30 tam saniye** olarak seçilen çıktı süresidir (varsayılan **5**). Continue Video son kareden devam eder ve kaynakla birleştirilmiş video yerine **yalnızca yeni bölümü** verir.
- `resolution` yalnızca **720p** olabilir. Senkronize ses otomatik üretilir; ayrı bir ses düğmesi yoktur. Duyulmasını istediğin sesleri anlat. Gerekiyorsa `no speech` (konuşma olmasın) veya `no music` (müzik olmasın) yaz; sessizlik önemliyse sonucu kontrol et.
- `aspect_ratio` için `16:9`, `9:16`, `1:1`, `4:3`, `3:4` veya `21:9` seçebilirsin. **Auto** yalnızca Image to Video, Video to Video ve Continue Video’da bulunur. Bu seçimde `aspect_ratio` gönderilmez; fal ilk görsele veya ilk videoya en yakın desteklenen oranı seçer. Video to Video’da fal kaynakları çıktı boyutuna ve 24 fps’ye dönüştürür.
- İsteğe bağlı medya kabul eden modlarda kişi, ürün, mekân veya stil için **en fazla 20 görsel** (`reference_image_urls`), konuşma veya müzik için **en fazla 5 ses klibi** (`reference_audio_urls`) ekleyebilirsin. fal her ses klibini WAV’a dönüştürür ve **ilk 30 saniyesini** kullanır. Bunlar ek video kaynağı değil, referanstır.

**Prompt yazımı**

[Meta’nın Muse Video 2 rehberi](https://dev.meta.ai/docs/skills/muse-video-2-guide.md) her klipte tek bir belirgin harekete odaklanmayı önerir. Kurgu notları yerine izleyicinin ne görüp duyacağını anlat. Ayrıntılı sahneleri yaklaşık 10 saniyelik parçalar hâlinde deneyebilirsin. Konuşanı belirt ve her repliği konuşulacağı dilde, tırnak içinde bir kez yaz.

Önce dosyaları ekle. Editör, alıntılanan diyalog dışındaki `@REF_IMAGE_1`, `@AUDIO_1` ve `@VIDEO_1` gibi etiketleri Muse’un büyük/küçük harfe duyarlı etiketlerine dönüştürür. Numaralandırma her medya türünde ekleme sırasına göre 1’den başlar: `@Image1`–`@Image20`, `@Audio1`–`@Audio5` ve **yalnızca Video to Video’da** `@Video1`–`@Video5`. Sadece eklediğin dosyaları numaralarıyla an ve her birinin görevini belirt.

- **Text to Video:** `A red apple rolls across a sunlit wooden table and taps a cup. The camera follows at table height.` Tek hareketi, sesi ve kamerayı tarif et.
- **Image to Video:** `From the first frame, the painter slowly turns toward the window and smiles. The camera moves closer.` İkinci bir fotoğrafı değil, ilk kareden sonraki hareketi anlat.
- **Reference to Video:** `Ece from @Image1 enters the café from @Image2. In the voice of @Audio1 she says, "Günaydın."` Kişi, mekân ve sesi ayrı ayrı tanımla.
- **Video to Video:** `Restyle @Video1 as a snowy night. Use the camera movement from @Video2.` İstediğin değişikliği doğrudan söyle.
- **Continue Video:** `Continue seamlessly from the previous video. The cyclist rounds the bend and the sea comes into view.` Yalnızca sıradaki olayı anlat. Kaynağa `@Video1` **değil**, `the previous video` de. Sahne değişecekse `Hard cut to` ile başla ve yeni mekânı belirt.

**Brainstorm** seçili mod için üç metin fikri sunar. Birini seçerek düzenlenebilir prompt alanına aktar. **Enhance** mevcut taslağı moda, süreye ve kadraja göre geliştirir. İkisi de **AI settings → AI Text Model** içindeki kendi seçimini kullanır; metin istekleri ayrıca ücretlendirilebilir. İkisi de video isteği göndermez. Promptu kontrol edip hazır olduğunda **Generate** düğmesine bas.

**Ücret önizlemesi**

fal’ın liste fiyatı **üretilen saniye başına 0,08 $**. Video to Video ve Continue Video’da ayrıca **işlenen kaynak video saniyesi başına 0,08 $** alınır. Görsel ve ses referansları bu süreye eklenmez.

| Örnek | Tahmini ücret |
| --- | --- |
| Text, Image veya Reference: 5 / 10 / 30 sn çıktı | 0,40 $ / 0,80 $ / 2,40 $ |
| Video to Video: iki kaynak (4 + 6 sn) ve 5 sn çıktı | (4 + 6 + 5) × 0,08 $ = **1,20 $** |
| Continue Video: 45 sn kaynak ve 5 sn yeni bölüm | (30 + 5) × 0,08 $ = **2,80 $** |

Kaynak süresi bilinmiyorsa toplam ücret tahmini gösterilemez. Tahminin görünmemesi üretimin ücretsiz olduğu anlamına gelmez. İş tamamlandığında gerçek tutarı fal’ın faturalama ekranından kontrol et. fal tarifeleri: [çıktı](https://fal.ai/models/meta/muse-video-2/text-to-video/llms.txt), [birden fazla video](https://fal.ai/models/meta/muse-video-2/video-to-video/llms.txt), [devam klibi](https://fal.ai/models/meta/muse-video-2/continue-video/llms.txt).

### Happy Wan

Happy Wan (Alibaba Wan 4.0), fal.ai (`FAL_KEY`) üzerinde **Standard** (varsayılan) ve **Prime** olmak üzere iki katmanla çalışır; katman, arayüzdeki **Tier** denetimiyle seçilir ve taslakla sonuca kaydedilir. İki katman da aynı modeli, aynı girdi şemasını, aynı sınırları ve `alibaba/happy-wan` kuyruk uygulamasını paylaşır; **Prime**, fal’ın Prime tarifesiyle eşleşen `alibaba/happy-wan/prime/...` rotalarına gönderim yapar.

| İşlem | Standard (`alibaba/happy-wan/...`) | Prime (`alibaba/happy-wan/prime/...`) | Zorunlu girdiler | İsteğe bağlı girdiler |
| --- | --- | --- | --- | --- |
| Generate (metin) | [`text-to-video`](https://fal.ai/models/alibaba/happy-wan/text-to-video/api) | [`prime/text-to-video`](https://fal.ai/models/alibaba/happy-wan/prime/text-to-video/api) | `prompt` | `resolution`, `aspect_ratio`, `duration`, `audio`, `enable_safety_checker` |
| Generate (kareler) | [`image-to-video`](https://fal.ai/models/alibaba/happy-wan/image-to-video/api) | [`prime/image-to-video`](https://fal.ai/models/alibaba/happy-wan/prime/image-to-video/api) | `prompt`, `start_image_url` ve/veya `end_image_url` (en az biri) | `start_image_url`, `end_image_url`, `resolution`, `aspect_ratio`, `duration`, `audio`, `enable_safety_checker` |
| Generate (referanslar) | [`reference-to-video`](https://fal.ai/models/alibaba/happy-wan/reference-to-video/api) | [`prime/reference-to-video`](https://fal.ai/models/alibaba/happy-wan/prime/reference-to-video/api) | `prompt`, en az bir referans listesi | `reference_image_urls` (≤50), `reference_video_urls` (≤10), `reference_audio_urls` (≤10), `resolution`, `aspect_ratio`, `duration`, `audio`, `enable_safety_checker` |
| Edit | [`edit-video`](https://fal.ai/models/alibaba/happy-wan/edit-video/api) | [`prime/edit-video`](https://fal.ai/models/alibaba/happy-wan/prime/edit-video/api) | `prompt`, `video_url` (`Video 1`) | `reference_image_urls` (≤50), `reference_video_urls` (≤9, `Video 2`’den başlar), `reference_audio_urls` (≤10), `resolution`, `audio`, `enable_safety_checker` |
| Extend | [`extend-video`](https://fal.ai/models/alibaba/happy-wan/extend-video/api) | [`prime/extend-video`](https://fal.ai/models/alibaba/happy-wan/prime/extend-video/api) | `prompt`, `video_url` (`Video 1`) | `reference_image_urls` (≤50), `reference_video_urls` (≤9, `Video 2`’den başlar), `reference_audio_urls` (≤10), `resolution`, `duration` (yeni bölüm), `audio`, `enable_safety_checker` |

| Parametre | Aralık / tür | Varsayılan | Rotalar | Notlar |
| --- | --- | --- | --- | --- |
| `prompt` | Metin, 1–20.000 Unicode karakter | — | Beşi de | Zorunlu. Editör etiketleri gönderimden önce fal adreslemesine çevrilir. |
| `resolution` | `"480p" \| "720p" \| "1080p"` | `"1080p"` | Beşi de | Çıktı çözünürlüğü; seçili katmanla birlikte saniye başı ücreti belirler. |
| `aspect_ratio` | `"adaptive" \| "21:9" \| "16:9" \| "4:3" \| "1:1" \| "3:4" \| "9:16"` | `"adaptive"` | Metin, Görsel, Referans | `adaptive`, ekli medya varsa onun oranını izler. Edit ve Extend’de gönderilmez ve reddedilir. |
| `duration` | Tam sayı `2`–`45` veya JSON `null` (Auto) | `5` | Metin, Görsel, Referans, Extend | Arayüz Auto için `-1` saklar ve JSON `null` gönderir. Extend’de yalnızca **eklenen yeni bölümün** süresidir. Edit’te gönderilmez ve reddedilir (çıktı `video_url` süresini izler). |
| `audio` | `boolean` | `true` | Beşi de | Çıktı videosuna üretilen ses kanalını ekler. |
| `enable_safety_checker` | `boolean` | `false` | Beşi de | fal girdi/çıktı denetimi varsayılan olarak kapalıdır (`false`) ve arayüzde ayrı bir anahtar olarak gösterilmez. |
| `start_image_url` | HTTPS URL | — | Yalnızca Görsel | Çıktının ilk karesi; tek başına veya `end_image_url` ile kullanılabilir. |
| `end_image_url` | HTTPS URL | — | Yalnızca Görsel | Çıktının son karesi; tek başına veya `start_image_url` ile kullanılabilir. |
| `video_url` | HTTPS URL | — | Edit, Extend | Kaynak klip (`Video 1`). 45 saniyelik video toplamına dahildir ve ücretlendirilir. |
| `reference_image_urls` | En fazla 50 HTTPS URL | — | Referans, Edit, Extend | 1’den başlayan liste sırası (`Image 1`, `Image 2`, …). |
| `reference_video_urls` | En fazla 10 HTTPS URL (Referans) veya en fazla 9 (Edit/Extend) | — | Referans, Edit, Extend | Referans modunda `Video 1`’den, Edit ve Extend’de `Video 2`’den başlar. |
| `reference_audio_urls` | En fazla 10 HTTPS URL | — | Referans, Edit, Extend | 1’den başlayan liste sırası (`Audio 1`, `Audio 2`, …). |

**Referans sınırları**

- İstek başına en fazla 70 referans: 50 görsel, 10 video ve 10 ses klibi.
- **Videolar:** MP4 veya MOV, klip başına 2–45 sn, 24–60 fps, dosya başına ≤100 MB; istekteki tüm videoların toplamı ≤45 sn. Edit ve Extend’de kaynak `video_url` bu 45 saniyelik toplama dahildir ve geriye en fazla 9 ek referans videosu (`Video 2`–`Video 10`) kalır.
- **Sesler:** WAV veya MP3, klip başına 2–45 sn, dosya başına ≤15 MB; istekteki tüm ses kliplerinin toplamı ≤45 sn.

**Arayüz eşleşmesi**

- **Katman (Tier):** Arayüzde **Standard** (varsayılan) veya **Prime** seç. Seçilen katman Standard ya da Prime fal rotasını (`alibaba/happy-wan/<rota>` veya `alibaba/happy-wan/prime/<rota>`) belirler, taslakla sonuca kaydedilir ve fal’a girdi alanı olarak gönderilmez.
- **İşlem menüsü:** Happy Wan, ortak **Generate**, **Edit** ve **Extend** menüsünü kullanır. **Generate** seçiliyken rota yalnızca ekli dosyalardan belirlenir: herhangi bir görseli İlk Kare veya Son Kare olarak işaretlemek `image-to-video` seçer (en fazla bir ilk ve bir son kare; video ve ses eklenmez); aksi hâlde ekli herhangi bir görsel, video veya ses `reference-to-video`, hiç ek yoksa `text-to-video` kullanır.
- **Edit ve Extend kaynağı:** Listedeki ilk ekli video `video_url` (`Video 1`) olarak gönderilir; sonraki videolar ek referans (`Video 2`, …) olur. Görsel ve ses klipleri referans olarak eklenebilir.
- **Auto süre:** Auto seçildiğinde JSON `null` gönderilir ve model süreyi prompt ile ekli medyadan belirler. Edit’te süre seçimi gizlenir (kaynak süresini izler). Extend yalnızca yeni eklenen bölümü döndürür; kaynak klibin birleştirilmiş kopyasını üretmez.
- **Prompt etiketleri:** Alıntılanan diyalog dışındaki editör etiketleri gönderimden önce dönüştürülür: Referans, Edit ve Extend’de `@REF_IMAGE_n` / `@REFERENCE[id]` → `Image N`, `@VIDEO_n` → `Video N`, `@AUDIO_n` → `Audio N`, kişi etiketleri → `the person shown in Image a and Image b`; Image to video modunda kare etiketleri `the first frame` / `the last frame` olur.

**Fiyatlandırma**

fal her iki katmanda da çıktı çözünürlüğüne göre saniye başına ücretlendirir. Metin ve Görsel rotaları yalnızca üretilen saniyeyi ücretlendirir (kareler, referans görseller ve ses klipleri ücretsizdir). Referans, Edit ve Extend rotalarında girdi video saniyeleri de hesaba katılır (Referans’ta referans videoları; Edit ve Extend’de kaynak video artı ek referans videoları). Standard’da girdi videosu çıktı oranıyla aynıdır; **Prime**’da girdi videosu **çıktı oranının %60’ı** üzerinden ücretlendirilir:

| Tarife (saniye başı liste fiyatı) | 480p | 720p | 1080p |
| --- | --- | --- | --- |
| Standard çıktı | 0,05 $ | 0,10 $ | 0,20 $ |
| Standard girdi videosu | 0,05 $ | 0,10 $ | 0,20 $ |
| **Prime çıktı** | **0,068 $** | **0,14 $** | **0,28 $** |
| **Prime girdi videosu** (çıktının %60’ı) | **0,0408 $** | **0,084 $** | **0,168 $** |

Standard liste fiyatı örnekleri:

- **Metin / Görsel (5 sn):** 480p’de 0,25 $, 720p’de 0,50 $, 1080p’de 1,00 $.
- **Referans (720p’de 5 sn çıktı + 5 sn referans video):** 1,00 $.
- **Edit (1080p’de 10 sn kaynak — 10 sn çıktı + 10 sn kaynak):** 4,00 $.
- **Extend (1080p’de 10 sn kaynak + 5 sn yeni bölüm):** 3,00 $.

Prime liste fiyatı örnekleri:

- **Metin / Görsel (5 sn):** 480p’de 0,34 $, 720p’de 0,70 $, 1080p’de 1,40 $.
- **Referans (720p’de 5 sn çıktı + 5 sn referans video):** 1,12 $.
- **Edit (1080p’de 10 sn kaynak — 10 sn çıktı + 10 sn kaynak):** 4,48 $.
- **Extend (1080p’de 10 sn kaynak + 5 sn yeni bölüm):** 3,08 $.

Maliyet önizlemeleri yukarıdaki liste tarifesinden yerel olarak hesaplanır. fal, Prime için 2026-12-14 00:00 UTC’ye kadar geçici %50 indirim duyurmuştur; kampanya indirimleri önizlemelere yansıtılmaz, gerçek tutar iş tamamlandıktan sonra fal faturalamasından gelir. Gerekli bir süre bilinmiyorsa (Auto süre veya süresi ölçülmemiş video klibi) önizleme tahmin yürütmek yerine maliyeti boş bırakır.

#### Happy Wan prompt rehberi

Happy Wan seçiliyken **Enhance**, fal’ın yayın örneklerine ve Alibaba’nın Wan serisi prompt kılavuzuna dayanan moda özel yönergeler kullanır. Genel geçer sıfatlar yerine somut görsel, fiziksel ve işitsel ayrıntılar daha iyi sonuç verir.

- **Önerilen yapı (çoklu çekim veya ~6 saniyeden uzun klipler):** tek cümlelik özet (format, tür, toplam süre — Auto’da süreyi yazma) → **Characters** (büyük harfli `NAME` ile tutarlı yüz, kıyafet ve aksesuarlar) → **Look** (ortam/film dokusu, ışık yönü, palet, yüzey dokuları) → **Camera** (lens hissi, kamera hareketi, odak) → **Zaman kodlu akış** (`0-6s:`, `6-12s:`, … toplam süreyi boşluksuz kaplayacak şekilde; Auto’da `Shot 1:`, `Shot 2:`; ≤6 sn klipleri tek kesintisiz çekim olarak bırak) → **Sound** (ortam sesi, foley, enstrümanlar veya `no music`; `audio` kapalıysa ses yönergesi ekleme) → **Kapanış kısıtları** (kesme kuralı, kimlik kilidi ve ekranda yazı istenmiyorsa `No subtitles, no captions, no on-screen text, no logos, no watermarks.`).
- **Moda özel kurallar:**
  - **Text to video:** Her karakteri, kıyafeti, mekânı, ışığı ve sesi sözlerle kur.
  - **Image to video:** Verilen ilk ve/veya son kareyi kesin görsel referans say; durağan görselle çelişmeden hareketi, kamera yolunu ve geçişi anlat.
  - **Reference to video:** Ekli dosyaları liste sırasıyla (`Image 1`, `Video 1`, `Audio 1`) an, her birinin rolünü bir kez belirt, ses klonlama için bir kez `Voice timbre references Audio N` yaz ve ekli olmayan bir numaraya atıf yapma.
  - **Video edit:** `Video 1` üzerinde neyin ekleneceğini, silineceğini, değişeceğini veya yeniden aydınlatılacağını doğrudan söyle (gerekirse `4-6s` gibi aralıklarla) ve nelerin değişmeden kalacağını açıkça belirt. Ek referans videoları `Video 2`’den başlar; süre veya görüntü oranı yazma.
  - **Extend video:** `Extend Video 1:` ile başla ve yalnızca son kareden kesintisiz devam eden yeni bölümü anlat; karakter, kıyafet, ışık, kamera ivmesi ve ortam sesi tutarlılığını yinele.
- **Diyalog biçimi:** Konuşmaları `NAME (delivery): "exact line"` biçiminde ve istenen dilde aynen yaz (30’dan fazla dil ve lehçe desteklenir). Konuşma istemiyorsan açıkça `No dialogue.` ekle.

**Örnekler**

- **Text to video (5 sn):**
  > A 5-second tabletop commercial shot of a ceramic pour-over dripper in a sunlit Kyoto cafe. Look: 35mm macro lens, soft morning window light from camera left, fine steam, warm walnut and matte stoneware, natural film grain. Camera: slow controlled push-in from medium close-up to tight detail as a gooseneck kettle pours a thin ribbon of hot water in a spiral over fresh coffee grounds, dark bloom rising and amber coffee dripping into a glass carafe. Sound: steady water pour, soft hiss of blooming grounds, quiet wooden room tone, no music. No dialogue. One single continuous take, absolutely no cuts. No subtitles, no captions, no on-screen text, no logos, no watermarks.
- **Reference to video (12 sn):**
  > A 12-second editorial fashion scene. Image 1 is the model’s face and hair; Image 2 is the tailored olive trench coat she wears; Image 3 is the brutalist concrete courtyard location; Audio 1 is her voice timbre. Look: large-format digital cinema, crisp overcast daylight, cool concrete against warm olive fabric, subtle film grain. Camera: smooth tracking shot moving alongside her, then circling to a close-up. 0-6s: Full-body tracking shot as the woman from Image 1 crosses the wet concrete plaza of Image 3 wearing the unbuttoned coat from Image 2, hem lifting in a breeze. 6-12s: Medium close-up as she stops beside a pillar, glances over her shoulder, and speaks in the voice timbre of Audio 1. MODEL (calm, understated): "Autumn starts when the rain hits stone." Sound: heels on damp concrete, soft wind across the courtyard, quiet acoustic bass note, no extra crowd noise. Use hard cuts only between shots, no morphing or dissolves. Keep every character and garment identical to Image 1 and Image 2. No subtitles, no captions, no on-screen text, no logos, no watermarks.
- **Video edit:**
  > Edit Video 1: replace the runner’s grey hoodie with the red quilted vest from Image 1 and shift the bright afternoon street to light evening snowfall with wet dark pavement and warm streetlamp reflections. Keep the runner’s face, stride rhythm, camera tracking speed, passing pedestrians, and surrounding buildings from Video 1 completely unchanged. Sound: keep the original footstep cadence and breathing while softening the street ambience into muffled winter air, no music. No subtitles, no captions, no on-screen text, no logos, no watermarks.
- **Extend video (10 sn):**
  > Extend Video 1: continue seamlessly for 10 seconds from the final frame as the detective in the charcoal overcoat pushes open the heavy oak door and steps inside the darkened archive room. Camera: keep the exact handheld over-the-shoulder momentum from Video 1, gliding past his shoulder into the room as his flashlight beam sweeps tall wooden shelves and stops on an open ledger on the desk. 0-5s: He crosses the threshold, door creaking half-shut behind him, dust motes flaring in the torch beam. 5-10s: Camera pushes past him toward the desk as he leans in and turns one yellowed page with a gloved thumb. Sound: heavy door latch, muffled rain outside fading behind the wall, floorboards creaking under boots, crisp paper rustle, no music. No dialogue. One single continuous take, absolutely no cuts. Keep the detective’s face, coat, lighting, and film grain identical to Video 1. No subtitles, no captions, no on-screen text, no logos, no watermarks.

**Kaynaklar:** [fal üzerinde Happy Wan](https://fal.ai/happy-wan) · fal API şemaları — Standard ([`text-to-video`](https://fal.ai/models/alibaba/happy-wan/text-to-video/api), [`image-to-video`](https://fal.ai/models/alibaba/happy-wan/image-to-video/api), [`reference-to-video`](https://fal.ai/models/alibaba/happy-wan/reference-to-video/api), [`edit-video`](https://fal.ai/models/alibaba/happy-wan/edit-video/api), [`extend-video`](https://fal.ai/models/alibaba/happy-wan/extend-video/api)) ve Prime ([`prime/text-to-video`](https://fal.ai/models/alibaba/happy-wan/prime/text-to-video/api), [`prime/image-to-video`](https://fal.ai/models/alibaba/happy-wan/prime/image-to-video/api), [`prime/reference-to-video`](https://fal.ai/models/alibaba/happy-wan/prime/reference-to-video/api), [`prime/edit-video`](https://fal.ai/models/alibaba/happy-wan/prime/edit-video/api), [`prime/extend-video`](https://fal.ai/models/alibaba/happy-wan/prime/extend-video/api)) · [Alibaba Cloud Model Studio: Wan 3.0 Video Generation Prompt Guide](https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation-prompt-guide) (aynı Alibaba Wan model ailesinin Wan 3.0 prompt kılavuzu) · [fal: How to Use Wan 3](https://fal.ai/learn/tools/how-to-use-wan-3).

Bazı referans videolarının hazırlanması ayrı bir fal.ai isteği gerektirir. Üretimi başka sağlayıcı yapsa da bu adım için `FAL_KEY` gerekir. Fiyat, izin ve sınırları her sağlayıcı kendisi belirler. Bir seçenek desteklenmiyorsa uygulama başka bir ücretli modele veya sağlayıcıya geçmez.

## Yaratıcı metin ve YouTube görüntülerinin analizi

**AI settings → AI Text Model** içinde görsel **Enhance** (galeri düzenleyicisi dahil), video **Enhance** ve **Brainstorm** için ayrı ayrı model seçebilirsin. Her biri, araca özel seçim yoksa **GPT-6.3 Astra / High** kullanır. Astra’yı kendin seçtiğinde de düşünme seviyesi **High** olur. Başka bir model seçtiysen o seçim geçerlidir.

Genel ayar **Claude Opus 5.5 / Medium** ile başlar. Varyasyonlar için ayrı bir model seçmediysen genel ayar kullanılır. Kayıtlı tercihler, sabitlenmiş sağlayıcılar ve geçmiş sonuçlar değişmez.

Astra ve GPT-6.2 Sol ayrı modellerdir; **Provider routing** içinde her birinin rotasını ayrı seç. fal.ai üzerinden metin üretirken [OpenRouter geçidi](https://fal.ai/models/openrouter/router/openai/v1/chat/completions/api) `FAL_KEY` ile çalışır; ayrıca OpenRouter anahtarı gerekmez.

**Gerçek YouTube görüntülerini okumak** ayrı bir işlemdir: Gemini 4 Hydrogen açık olmalı ve doğrudan **`GEMINI_API_KEY`** tanımlanmalıdır. Yaratıcı metin için kullandığın fal.ai, EvoLink veya OpenRouter anahtarı bunun yerini tutmaz. Seçilen yaratıcı model, videoyu kendisi izlemeden Gemini'nin gözlemlerinden brief hazırlayabilir. Arama ve video bilgileri için **`YOUTUBE_API_KEY`** (YouTube Data API v3) gerekir. Google OAuth bilgileri yalnızca webde oturum açmak içindir.

## Anahtar oluştur

Sağlayıcının panelinde bir anahtar oluştur ve masaüstünde ilgili alana kaydet. Web kurulumunda, kurulum sahibi karşılık gelen **sunucu** ortam değişkenini tanımlar ve uygulamayı yeniden dağıtır. Yalnızca kullanacağın sağlayıcıları ve özellikleri yapılandır.

| Sağlayıcı | Sunucu değişkeni | Başlangıç |
| --- | --- | --- |
| fal.ai | `FAL_KEY` | [Anahtar paneli](https://fal.ai/dashboard/keys) |
| EvoLink | `EVOLINK_API_KEY` | [EvoLink hesabı](https://evolink.ai) |
| ImagineArt | `IMAGINE_API_KEY` | [ImagineArt API platformu](https://platform.imagine.art/docs) |
| OpenAI | `OPENAI_API_KEY` | [API anahtarları](https://platform.openai.com/api-keys) |
| OpenRouter | `OPENROUTER_API_KEY` | [API anahtarları](https://openrouter.ai/settings/keys) |
| Anthropic | `ANTHROPIC_API_KEY` | [Claude Console API anahtarları](https://console.anthropic.com/settings/keys) |
| Google Gemini | `GEMINI_API_KEY` | [Google AI Studio](https://aistudio.google.com/apikey) |
| YouTube Data API | `YOUTUBE_API_KEY` | [API'yi etkinleştir ve kimlik bilgisi oluştur](https://developers.google.com/youtube/data/getting-started) |

YouTube için kendi Google Cloud projeni oluştur/seç, **YouTube Data API v3** servisini etkinleştir ve bu projeye ait API anahtarı oluştur. Gemini anahtarı, bu servisin etkinleştirilmesi ve kotasının yerine geçmez. API kullanımı ile tüketici sohbet abonelikleri ayrı ürünlerdir; sohbet aboneliğinin API isteklerini karşıladığını varsayma.

## Örnek kurulumlar

| İsteğin | Ekle ve seç |
| --- | --- |
| Görsel, yaratıcı metin ve desteklenen videolar için tek fatura | `FAL_KEY` ekle; modelleri fal.ai'da bırak. MAGI-2 ve görüntü analizi için başka sağlayıcılar gerekir. |
| Yalnızca MAGI-2 | `EVOLINK_API_KEY` ekle; MAGI-2'yi EvoLink'te bırak. |
| ImagineArt'ın kendi modelleri veya ImagineArt görsel rotası | `IMAGINE_API_KEY` ekle; mevcut görsel modelleri için **Provider routing** içinde ImagineArt'ı seç ya da bir ImagineArt modeli seç. |
| Doğrudan Gemini ile Nano, görsel ve video Enhance, Brainstorm | `GEMINI_API_KEY` ekle; Nano ve Gemini 4 Hydrogen için Google Gemini’yi seç. Üç metin aracının menüsünde de Gemini 4 Hydrogen seç. |
| Doğrudan OpenAI ile Sunburst, görsel ve video Enhance, Brainstorm | `OPENAI_API_KEY` ekle; Sunburst ve GPT-6.3 Astra için OpenAI rotasını seç. GPT-6.2 Sol kullanmak istersen onun da rotasını ayarla ve ilgili araçta Sol’u seç. |
| YouTube analizi ve yeni kapak fikirleri | Arama için YouTube Data API'yi, görüntüler için doğrudan Gemini'yi yapılandır; ardından metin ve görsel rotalarını seç. |
| OpenRouter gibi desteklenen alternatif bir sağlayıcıyla devam | Anahtarını koruyup sağlayıcıyı sabitle veya yapılandırılmış ilk rotayı kullanmak için açıkça Auto seç. |

## Maliyet ve anahtar güvenliği

Uygulamadaki tahmin sağlayıcı bakiyesi veya fatura değildir. Metin düşünmesi, referanslar, kalite, video süresi ve ön işlem ayrıca maliyete etki edebilir. Harcama sınırlarını sağlayıcılardan belirle, kullanım panellerini takip et.

Anahtarlar masaüstünde **macOS Anahtar Zinciri / Windows Credential Manager'a**, webde **sunucu ortam değişkenlerine** aittir. Prompt, ekran görüntüsü, GitHub issue'su, public repo veya `VITE_*` değişkenine koyma. Üretim için yönetici seviyesinde faturalama anahtarları gerekmez. `FAL_ADMIN_KEY`, `OPENAI_ADMIN_KEY` ve `OPENAI_PROJECT_ID`, web sürümünün isteğe bağlı faturalama raporu ayarlarıdır.

Geliştiriciler için doğruluk kaynağı: [sağlayıcı kaydı](../../src/lib/providers.ts), [model seçenekleri](../../src/types.ts), [görsel yönlendirme](../../src/services/geminiService.ts), [video yönlendirme](../../src/services/runwayService.ts), [YouTube analizi](../../src/services/youtubeBriefService.ts), [yerel anahtar alanları](../../desktop/macos/Sources/BananaStudio/KeyVault.swift).
