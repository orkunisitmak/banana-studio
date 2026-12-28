# Banana Studio ile ilk projen

[Ana sayfa](README.md) · [English](../en/guide.md) · [Kurulum](desktop.md) · [Modeller ve anahtarlar](models.md)

Banana Studio yaratıcı bir projenin adımlarını aynı yerde toplar: referanslarını hazırla, fikrini anlat, alternatifleri keşfet, üret, düzenle ve sakla. Yapay zekâ modelleri harici servislerdir; uygulama bunları kullanacağın arayüz ve proje düzenleyicisidir.

## Çalışma alanını seç

Mac veya Windows'ta kişisel kullanım için [bağımsız uygulamayı indir](desktop.md). Yerel bir galeri açar, yalnızca kullanacağın servislerin anahtarlarını ister. Banana Studio hesabı açman veya veritabanı kurman gerekmez.

Tarayıcıdan ortak bir alan kullanmak için [web sürümünü kur](deploy.md). Alan sahibi Google girişini, erişimi ve sunucu anahtarlarını yönetir. Masaüstü ve web galerileri ayrıdır; aralarında otomatik aktarım yoktur.

## Galeriden prompt yaz

Galeri ve prompt kutusu aynı ekrandadır. Sonuçların, klasörlerin ve arama sayfayı kaplar; alttaki kutu promptu, referansları, modeli, ayarları ve ücret tahminini içerir, sen gezinirken yerinde kalır. Üst satırındaki ok kutuyu prompt, fiyat ve üretim düğmesinden oluşan tek satıra küçültür; yeniden açmak için satıra veya oka tıkla. Taslağından hiçbir şey kaybolmaz ve seçimin o tarayıcıda hatırlanır. Telefonda ve çok kısa pencerelerde kutu küçük başlar: bütün ayarları açmak için prompta veya oka, yeniden küçültmek için galeriye dokun. Bir çalışma açıkken kutu gizlenir, taslağın korunur. Salt okunur galeride prompt kutusu yoktur.

## İlk görselini üret

1. Masaüstünde **Provider keys** bölümünü aç; webde alan sahibinden servisi ayarlamasını iste.
2. Kullanacağın rotanın anahtarını ekle. Örneğin varsayılan görsel rotaları için fal.ai anahtarı ekle.
3. Galerinin altındaki prompt kutusunda görsel üretimini ve modelini seç. Sunburst için doğrudan OpenAI gibi alternatif bir rota kullanacaksan **AI settings → Provider routing** içinde o sağlayıcıyı seç.
4. İstediğini yaz: “Gün doğumunda bir dağ evinin sıcak tonlarda editoryal illüstrasyonu; sade şekiller, geniş kompozisyon.”
5. Modelin desteklediği en-boy oranı, boyut, kalite ve görsel sayısını seç. Üretim düğmesinin yanındaki tutar tahmini toplamdır; nasıl hesaplandığını görmek için üzerine gel, odaklan veya dokun. Yol gösterir; sabit fiyat değildir.
6. **Generate image** düğmesine bas. İşi hemen üstteki galeriden takip et; sonucu aç veya indir.

Promptu kendin yazabilirsin. Enhance ve Brainstorm isteğe bağlıdır; farklı bir servis anahtarı gerektirebilir.

## Referansı kullan, istemeden edit yapma

Prompt kutusunda **Image / Add reference images** düğmesinden veya kütüphaneden görsel ekle. Dosyaları galerinin herhangi bir yerine de bırakabilirsin. Var olan bir sonucu kullanmak için kartını prompt kutusuna sürükle ya da galeri kartında **Use as Reference**, detaylarında **Reference** seç. `@` menüsüyle amacını belirt: nesne, kişi, renk paleti veya stil örneği.

Örneğin: “Yeni bir split-screen sahne oluştur. Solda `@[Reference 1]`, sağda `@[Reference 2]` içindeki kişi olsun.” Editörün sunduğu gerçek etiketleri kullan.

Referans eklemek **yeni görsel üretimi** başlatır. Korumalı alan düzenleme ancak açıkça **Edit image** bölümüne girip alan seçtiğinde başlar. Stil örneği görsel dil için yol gösterir; otomatik olarak kopyalanacak sahneye veya kullanılacak kimliğe dönüşmemelidir.

**Saved References** penceresini klasör düğmesiyle aç. PNG, JPG veya WebP dosyalarını **Images** sekmesine bıraktığında görseller taslağa eklenmeden kütüphaneye kaydedilir. **People** sekmesine fotoğraf bırakarak yeni bir kişi oluşturabilir veya açık kişi düzenleyicisine fotoğraf ekleyebilirsin. Seçili fotoğrafları (en fazla 16) kontrol et, bir ad gir ve **Save person** düğmesine bas. Kütüphaneden seçmediğin sürece taslağa hiçbir şey eklenmez. **Images** sekmesinde karta dokunmak görseli taslağa ekler; kalem düğmesi ad, görünürlük ve **Remove** seçeneklerini açar.

**People** kayıtları aynı kişinin fotoğraflarını gruplar. Aynı kişiye ait birden fazla fotoğraf, birden fazla kişi istenmesi anlamına gelmez. İstediğin pozu, hareketi ve kıyafeti brief'e yaz.

## Enhance ve Brainstorm

![Gerçek kapakların üzerinde Brainstorm paneli](../assets/brainstorm-real.jpg)

Görsel üretiminde **Brainstorm** içinde genel fikirler için **Simple**, kapaklar için **YouTube** seç. Fikir sayısı, prompt kutusundaki görsel sayısından ayrıdır. Örneğin beş fikir ve fikir başına dört görsel, yirmi sonuç üretir. Referans rolü özeti kimlik fotoğraflarını gruplar; aynı kişiye ait altı fotoğraf hâlâ tek kişiyi temsil eder. [Muse Video 2](#muse-video-2) ise toplu video üretmek yerine seçmen için üç metin fikri sunar.

**How to generate** bölümündeki varsayılan **1 image first** seçeneği yalnızca istenen ilk görseli üretir ve kalanları göndermeden önce galeride onayını bekler. Bu görsel toplam adede dahildir; sağlayıcının normal ücretine veya plan kotasına tabidir. Durdurursan, promptu veya ayarları değiştirirsen ya da sayfayı yenilersen kalan görseller gönderilmez. **Generate all** bütün partiyi tek seferde gönderir. Tek bir **Nano Banana 3** veya **Seedream 5.5** isteği birden fazla görsel ya da katman üretecekse bu seçenek gerekir.

Farklı konseptlerden oluşan bir seri yerine mevcut fikrini geliştirmek istediğinde **Enhance** kullan. Seçili üretim modeline uygun talimat hazırlar; göndermeden önce metni kontrol edip düzenleyebilirsin. **Revert**, hazırlama öncesindeki taslağı geri getirir.

Metin modeli ve sağlayıcı ayarları için hesap menüsünü aç. Web sürümünde yöneticiysen **Workspace admin → AI settings** yolunu izle. Üyeysen veya masaüstü uygulamasını kullanıyorsan doğrudan **AI settings** seçeneğine tıkla.

Görsel ve video için aynı **Enhance** düğmesini kullanırsın. **AI settings → AI Text Model** bölümünde görsel **Enhance** (galeri düzenleyicisi dahil), video **Enhance** ve **Brainstorm** için ayrı ayrı model seçebilirsin. Üçünde de varsayılan **GPT-6.3 Astra / High**. Astra’yı kendin seçsen de düşünme seviyesi **High** olur. Başka bir model istersen ilgili aracın menüsünden Claude Opus 5.5, GPT-6.2 Sol, Gemini 4 Hydrogen veya Gemini 4 Neon seçip kaydet.

Yalnızca genel modeli değiştirmek bu üç aracı etkilemez. Genel ayar **Claude Opus 5.5 / Medium** ile başlar. Varyasyonlar için ayrı bir model seçmediysen bu ayar kullanılır. [Her modelin desteklediği sağlayıcılara bak](models.md).

Üretim açıklamaları Türkçe yazsan da İngilizce hazırlanır. Görselde görünmesini istediğin yazılar, özel isimler ve alıntılanan diyaloglar istenen dilde korunur. Tam ifade önemliyse geliştirilmiş promptu gözden geçir.

YouTube kapaklarında Brainstorm, kişilerin kameraya bakması ve sen sabit kıyafet istemedikçe fikirler arasında farklı kombinler kullanılması yönünde talimat içerir. Bunlar modele verilen yönergelerdir; kusursuz anatomi, benzerlik veya tıklanma oranı garantisi değildir.

## Yalnızca seçtiğin bölümü düzenle

1. **Gallery** görünümünde bir görsel aç, **Edit image** seç.
2. **Mask** ile çevresini çiz veya **Rectangle** ile kutu seç. Kapalı maskenin içi dolar.
3. Birden fazla alan için katmanları kullan. **Shift + çizim** katman ekler; seçtiğin katmanı yeniden çizebilir veya yatay şeritten kaldırabilirsin.
4. Değişikliği anlat; modeli, kaliteyi ve görsel sayısını seç; istersen promptu Enhance et.
5. İstersen **REF** ile ek referans görselleri yükle; edit promptunda `@` yazarak etiketlerini kullan.
6. İşi gönder, yeni sonuçları incele. Kaynak/sonuç karşılaştırma kaydırıcısıyla değişikliği kontrol et.

Sonuç yalnızca son seçimin içine uygulanır; dış pikseller kaynak görselden korunur. Poz veya siluet değişecekse yeterli çevreyi seç: elde tutulan nesneyi silmek için el ve bilek de seçime dahil edilmek zorunda olabilir. Uygulama seçimini kendiliğinden genişletmez.

![Gerçek alan editörü, referanslar ve prompt kontrolleri](../assets/edit-controls-real.jpg)

İş kabul edilince Generate düğmesi yeni gönderim için açılır; kilitli bir “Generating” durumunda beklemen gerekmez. Sonuçlar editörün sonuç şeridine ve ayrı galeri kayıtlarına gelir. Başka deneme için mevcut kaynağı ve seçimleri tutabilir veya bitmiş sonucu inceleyebilirsin.

![Daha önce tamamlanmış editin kaynakla karşılaştırması](../assets/comparison-real.jpg)

Yeni sonuçtan devam etmek için **Edit this result**, ilk kaynaktan tekrar denemek için kaynağa dönüş seçeneğini kullan. Sonuçlar ayrı galeri kayıtlarıdır.

## Canvas'ı genişlet

**Edit image** içinde **Expand canvas** ile görseli başka bir orana çevir; örneğin kare kapağı 16:9'a ya da 16:9 thumbnail'ı 9:16 Short'a. Yeni oranı ve orijinalin nerede duracağını (sol, orta, sağ ya da üst/alt) seç. Önizleme yeni canvas'ı gösterir: kesikli çerçeve orijinaldir, bulanık alanları model boyar. Prompt isteğe bağlıdır; yazmazsan model sahneyi doğal biçimde sürdürür.

İki tarafın birleştirildiği ince dikiş (8–32 px) dışında orijinal yeniden boyanmaz. Orijinal önce yeni canvas'a ölçeklenerek yerleştirilir; bu yüzden pikselleri yeniden örneklenebilir. Genişletilmiş canvas 0,66–8,3 megapikseldir ve her kenarı en fazla 3840 px olabilir. İki canvas'ın boyutu farklı olduğu için genişletilmiş sonuçlar kaynak/sonuç karşılaştırması olmadan açılır.

## YouTube kapağı planla

1. **YT** bölümünü aç, kanal veya video bul. Arama YouTube Data API anahtarı kullanır.
2. Videoyu analiz et. Görüntüyü Gemini okur; seçili yaratıcı model son brief'i hazırlar. [Birlikte gereken anahtarları incele](models.md).
3. Bölümün ana vaadini ve seçili kişileri kontrol et. Farklı yön için Brainstorm'dan önce brief'i değiştir.
4. Kimlik/nesne referansları veya kanalın önceki kapaklarını stil örneği olarak ekle. Amaç belirsizse referansın rolünü açıkla.
5. Fikir ve görsel sayılarını belirle, Brainstorm yap ve sonuçları karşılaştır.
6. Bir sonucu açıp **YouTube** ile örnek YouTube akış yerleşiminde değerlendir.

Analiz, süresi bilinen, yayımlanmış ve en fazla 2,5 saatlik videoları kabul eder; aktif canlı yayınlar desteklenmez. Google'ın/sağlayıcının videoya erişebilmesi de gerekir. Analizi kullanmadan önce gözden geçir.

## Video üret

Prompt kutusunda videoya geç ve önce modeli seç; modlar, süreler, boyutlar ve gerekli girdiler değişir.

| Aile | Akış |
| --- | --- |
| Seedance 2.5 | Metin, kare ve referanslarla üret. Geçişi yönlendirmek için iki durağan görseli ilk ve son kare olarak işaretle. Edit ve Extend için fal.ai (US) veya EvoLink (Relaxed) gerekir. |
| MiniMax H3 Max | fal.ai veya EvoLink üzerinden metin, kare ve referanslarla üret. Extend, Lip Sync ve Recast için fal.ai kullan. |
| Gemini Omni 1.2 Flash | fal.ai üzerinden metin, kare veya referanslarla üret; kaynak videoyu düzenle, uzat veya çözünürlüğünü yükselt. |
| MAGI-2 | EvoLink üzerinden metin, ilk/son kare veya referanslarla üret. Referans modu tek başına ses de kabul eder. |
| Happy Wan | fal.ai üzerinde (**Standard** ve **Prime** katmanlarıyla) metin, ilk/son kare veya en fazla 70 referansla 45 saniyeye kadar doğal sesli video üret; kaynak videoyu düzenle veya uzat. |
| [Muse Video 2](#muse-video-2) | fal.ai üzerinde beş moddan biriyle 720p, 4–30 saniyelik, senkronize sesli klip üret. |

### Muse Video 2

**Video → Muse Video 2** seç. Video üretimi yalnızca fal.ai üzerinden çalışır. Masaüstünde fal.ai anahtarını **Provider keys** bölümüne ekle. Webde kurulum sahibi `FAL_KEY` değişkenini tarayıcıda değil, sunucuda tanımlar.

1. **Önce aksiyonu seç**, sonra o moda uygun dosyaları ekle. Görsel ilk kare olacaksa **Image to Video**, yalnızca kişiyi veya nesneyi gösterecekse **Reference to Video** seç.
2. **Çıktı süresini** 4–30 saniye arasında tam sayı olarak seç (varsayılan 5). Çözünürlük 720p’dir. Text ve Reference modlarında varsayılan oran 16:9’dur. Diğer üç modda **Auto**, ilk görsele veya videoya en yakın desteklenen oranı seçer. İstersen sabit oran da seçebilirsin.
3. **Tek bir hareketi ve duyulacak sesi anlat.** Ses otomatik olarak görüntüyle eşleşir. Her repliği tırnak içinde bir kez yaz ve konuşanı belirt. Gerekiyorsa `no music` (müzik olmasın) veya `no speech` (konuşma olmasın) ekle.
4. **Fikir al veya taslağını geliştir.** Muse seçiliyken **Brainstorm** üç metin fikri önerir. Birini seçerek prompt alanına aktar ve düzenle. **Enhance** mevcut taslağı moda, süreye ve kadraja uyarlar. İsteğe bağlı bu metin istekleri ücretli olabilir ama hiçbiri video isteği göndermez.
5. Dosyaları, promptu ve tahmini ücreti kontrol edip **Generate** düğmesine bas. fal’ın liste fiyatı çıktı saniyesi başına 0,08 $ (5 sn için 0,40 $). Video to Video ve Continue Video’da işlenen kaynak saniyesi başına 0,08 $ daha eklenir: 5 sn kaynak + 5 sn çıktı için tahmin 0,80 $. Gerçek tutarı fal’ın faturalama ekranından kontrol et.

**[Meta’nın önerilerine](https://dev.meta.ai/docs/skills/muse-video-2-guide.md) göre bir prompt dene.** Önce dosyaları ekle. Etiketler büyük/küçük harfe duyarlıdır ve her medya türünde ekleme sırasına göre 1’den başlar.

| Aksiyon | Eklenecek dosyalar | Örnek prompt |
| --- | --- | --- |
| Text to Video | Yok | `Güneş alan ahşap masada kırmızı bir elma yuvarlanıp fincana çarpar. Kamera elmayı masa hizasından takip eder.` |
| Image to Video | Yalnızca ilk kare için tek görsel | `Ressam yavaşça pencereye dönüp gülümser. Kamera yaklaşır.` |
| Reference to Video | İsteğe bağlı görsel ve ses; video yok | `@Image1 görselindeki Ece, @Image2 görselindeki kafeye girer. @Audio1 kaydındaki sesle "Günaydın." der.` |
| Video to Video | Her biri en az 4 sn, toplamı en fazla 30 sn olan 1–5 klip | `@Video1 klibini karlı bir geceye dönüştür. Kamera hareketini @Video2 klibinden al.` |
| Continue Video | En az 4 sn uzunluğunda tek kaynak klip | `Continue seamlessly from the previous video. The cyclist rounds the bend and the sea comes into view.` |

Son üç modda ayrıca en fazla 20 görsel ve 5 ses klibi (her birinin ilk 30 saniyesi) kullanabilirsin. `@Video1` yalnızca **Video to Video** içindir. [Continue Video](https://fal.ai/models/meta/muse-video-2/continue-video/api) uzun kaynağın **son 30 saniyesini** kullanır ve **yalnızca yeni klibi** verir. Sadece sıradaki olayı anlat veya `Hard cut to` ile başlayıp yeni mekânı belirt. Tek dosya istiyorsan klipleri kendin birleştir.

[Muse Video 2 ayarları, sınırları ve ücret örneklerine bak](models.md#muse-video-2).

### MAGI-2 prompt örnekleri

MAGI-2 seçiliyken **Enhance**, taslağını ve seçtiğin moda özel yönergeleri seçili metin modeline gönderir. Modelden, [Sand.ai’nin metin ve görsel kılavuzlarını](https://github.com/SandAI-org/MAGI-2-Preview/tree/main/inference/prompt_enhancement/prompts) temel alan bir JSON çekim planı ister. Yönergeler [MAGI-2’nin tam sürümüne](https://sand.ai/blog/magi-2/) ve seçtiğin süreye, görüntü oranına ve ses ayarına uyarlanır. Görsel modunda ilk kare ve varsa son kare metin modeline de gönderilir. Referans modunda numaralı girdiler ilk veya son kare sayılmaz. Üretmeden önce planı okuyup düzenleyebilir veya Enhance kullanmadan devam edebilirsin.

- **Image to Video:** İlk kareye kapalı, son kareye açık şemsiyeli fotoğrafı ekle. “Kamera sabit kalsın. İlk karedeki kişi kapalı kırmızı şemsiyesini yavaşça açsın. Son karede şemsiye, bitiş fotoğrafındaki gibi tamamen açık olsun. Kişi ve kadraj değişmesin.”
- **Reference to Video:** “Image 1’deki kişi aynı kalsın; şemsiyesinin biçimini ve rengini koru. Video 1’den yalnızca kamera hareketini al. Kişi şemsiyesini Audio 1’in ritmine göre çevirsin.”
- **Reference to Video, yalnızca ses:** “Karanlık bir vitrindeki kırmızı neon tabela, Audio 1’de davulun her vuruşunda yanıp sönsün.”

Arayüz girdileri kontrol eder, moda uygun kontrolleri gösterir. Bazı video referanslarının hazırlanması ayrıca fal.ai gerektirir. İşler sürerken masaüstü uygulamasını açık tut. Webde OpenAI görsel işleri için kalıcı kuyruk vardır; diğer servislerin kendi iş kayıtları ve takip akışları kullanılır. Zaman aşımı, ücretli isteğin hiç kabul edilmediği anlamına gelmez. Yeniden göndermeden önce işi/sonucu kontrol et.

[![Gerçek video üretimi önizlemesi](../assets/video-preview.gif)](https://github.com/orkunisitmak/banana-studio/raw/refs/heads/main/docs/assets/video-demo.mp4)

Bu, dokümantasyon için küçültülmüş ve sesi çıkarılmış mevcut bir MiniMax H3 klibidir. [15 saniyelik MP4'ü indir](https://github.com/orkunisitmak/banana-studio/raw/refs/heads/main/docs/assets/video-demo.mp4). Uygulamadaki oynatıcıda zaman çizgisi, oynat/duraklat, ses ve tam ekran kontrolleri bulunur. Geçmiş bir üretimdir; yeni H3 Max testi değildir.

## Düzenle ve yeniden kullan

Klasörleri, favorileri ve aramayı kullan. Referans, kişi ve şablon kaydet. Detaylarda mevcut prompt, model, boyut, maliyet, referans ve maske bilgileri gösterilir; eski kayıtlarda bazı alanlar bulunmayabilir.

Galeri **Original ratios** düzeninde açılır: görseller ve videolar kırpılmadan, kendi oranında görünür. Önizlemelerin kenarlarını kırpabilen sıkı düzen için **Grid density** menüsünden **Mosaic** seç. Seçimin o tarayıcıda hatırlanır; sütun sayısını değiştirdiğinde Original ratios düzenine dönülür. Düzen yalnızca önizlemeleri etkiler, kayıtlı dosyaları değiştirmez.

Kırpılmamış halini görmek için görseli aç. Tekerlek/pinch ile yakınlaştır, sürükleyerek gez, çift tıklayıp sığdır. Film şeridi yakındaki çalışmaları gösterir; birine geçmek için üzerine tıkla veya metin alanı dışında sol/sağ okları kullan. Details düğmesi veya **Shift+B** ile detay panelini gizle. Mobilde sola/sağa kaydırarak gezin, görseli aşağı kaydırarak detaydan çık. Edit hareketleri alan seçimine ayrılır.

Açık bir sonucu yeniden kullanmak için **Re-create** ile promptunu ve ayarlarını prompt kutusuna geri getir veya **Reference** ile mevcut taslağına ekle. İkisi de üretim başlatmaz. Varyasyonlar ise alternatifleri keşfetmen için yeni bir istek gönderir.

Çoklu seçimle çalışmaları birlikte taşı veya indir; görsel, video veya favorilere göre filtrele. Karşılaştırma penceresi seçili görselleri karşılaştırır; editlenmiş görselin **Comparison** anahtarı ayrıca kaynak/sonuç sliderını açar. Üst menüdeki aramayı **⌘K / Ctrl+K** ile de açabilirsin. Prompt ve ayarları şablon olarak, kimlik koleksiyonlarını People altında, diğer referansları ayrı kütüphanede sakla.

Herkese açık klasör bağlantıları ve çok kullanıcılı yönetim web sürümüne aittir. Yerel Mac klasörleri için herkese açık bağlantı oluşturulmaz.

## Çalışma alanının kullanımını incele

**Workspace admin → Usage** bölümünde tarih aralığı seçerek kayıtlı harcamayı kategori bazında görebilirsin. Üye satırını açarak her modelin istek sayısını ve maliyetini inceleyebilir veya üyenin galerisine gidebilirsin. **Unknown** fiyatın kaydedilmediğini, **partial** ise yalnızca bilinen tutarların toplandığını gösterir. **Provider billing** her sağlayıcının kendi rapor dönemine ait hesap toplamlarını ayrı gösterir.

Giriş izinlerini **Access** bölümünden yönetebilirsin; kendi erişimini buradan kaldıramazsın. **Settings → Usage history** üzerinden kayıtları silersen yalnızca seçtiğin dönemin değil, tüm tarihlerin kullanım kayıtları silinir. Bu işlem bütün limitler için bu ayın harcamasını da sıfırlar; limiti dolduğu için duran hesaplar yeniden üretim yapabilir. Sağlayıcının fatura geçmişi değişmez.

## Aylık harcama limiti koy

Üyeler ve masaüstü kullanıcıları bu ayın tahmini harcamasını **AI settings** içinde görür (takvim ayı, UTC). Masaüstü uygulamasında aylık bütçeyi buradan belirlersin; boş bırakırsan limit olmaz. Web sürümünde yöneticiler kendi harcamalarını **Workspace admin → Settings → Monthly spending** bölümünde görür ve üyeler için varsayılan limiti buradan ayarlar. Bir hesaba ayrı limit verebilir ya da onu limitten muaf tutabilirler. Yöneticiler, kendi hesaplarına limit koymadıkça varsayılandan etkilenmez.

Limite ulaşıldığında yeni görsel, edit, video, Enhance ve Brainstorm istekleri *Spending Limit Reached* mesajıyla durur. Kuyruktaki ve süren görsel ile videolar kabul edildikleri andan itibaren, üretim kutusunda gösterilen fiyattan sayılır; aynı anda gönderilen istekler bu yüzden limiti birlikte aşamaz. İş bitince ayrılan tutarın yerine kaydedilen maliyet geçer; başarısız ya da iptal edilen iş tutarı geri verir. Bir üretim kalan tutardan pahalıysa, rakamları gösteren bir mesajla geri çevrilir.

Bazı modellerin önceden belli bir fiyatı yoktur (GPT Image, token ile ücretlenen Nano Banana modelleri ve klip süresi bilinmeyen videolar). Bunlar toplam limitin altındayken başlar ve aşağıda anlatılan model ihtiyat tutarıyla sayılır; limitin biraz üzerine yalnızca sonuncusu çıkabilir. Enhance ve Brainstorm için tutar ayrılmaz, gerçek maliyetleri bitince eklenir.

fal.ai bir isteğin ücretini sonuçtan sonra yayımlar; bu yüzden fal görselleri ve Seedance videoları önce maliyetsiz görünür. Sunucu gerçek ücreti birkaç dakika sonra fal faturasından okur, bulamazsa yaklaşık dört gün boyunca aralıklarla yeniden dener. Bunun için fal anahtarının fatura okuma izni olmalıdır: web kurulumunda `FAL_ADMIN_KEY` değişkenine fal'ın **BILLING** ön ayarıyla oluşturulmuş bir anahtar tanımla. Bu izin yoksa maliyetler bilinmiyor olarak kalır.

Bu sorgu sonuçlanana kadar ya da sağlayıcı ücret bildirmediğinde kullanım günlüğündeki maliyet boş kalır (Nano Banana 3 çözünürlüğe bağlı token tabanlı maliyet önizlemesi gösterir ve ihtiyat tutarı 0,50 $'dır). Buna rağmen aylık harcama toplamı bunları ücretsiz saymak ya da üretimi hemen durdurmak yerine modele göre yüksek tarafta tutulan sabit bir ihtiyat tutarıyla (listede olmayan modeller için 1,00 $ varsayılanla) hesaba katar. Harcama göstergesi ve limit mesajı kaç üretimin tahmini olarak sayıldığını belirtir; bu nedenle limite biraz erken ulaşılabilir ve limiti yükseltmek yeni istekleri yeniden açar.

Limit, olağan kullanım için bir korumadır; kesin bir fatura tavanı değildir. Her ücretli istekten önce sunucuda denetlenir, ancak Banana Studio'nun kendi kullanım kayıtlarını toplar. Kabul edilen görsel ve videoların, ayrıca metin isteklerinin kaydını sunucu yazar. Tarayıcıdaki uygulama yalnızca geri kalanları kaydeder: YouTube video analizi dahil doğrudan Google Gemini'ye gönderilen metin istekleri ve sunucunun kaydedemediği videolar. Değiştirilmiş bir istemci bunları atlayabilir. Sağlayıcın ayrıca faturalandırır ve faturası bu tahminlerden farklı olabilir.

Devam et: [Masaüstü](desktop.md) · [Anahtarlar](models.md) · [Web kurulumu](deploy.md) · [Geliştirme](development.md) · [Güvenlik](../../SECURITY.md)
