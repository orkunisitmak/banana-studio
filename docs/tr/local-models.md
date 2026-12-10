# Yerel modeller: ücretsiz kullanım ve test rehberi

[Ana sayfa](README.md) · [Kurulum](desktop.md) · [Geliştirme](development.md)

Banana Studio, metin, görsel ve videoyu API anahtarı olmadan, bu bilgisayarda ve ücretsiz çalıştırabilir. Prompt, referans ve sonuçlar bilgisayarından çıkmaz. Kurulum dahil her şey uygulamanın içinden yapılır.

| İş | Motor | Model seçimi |
| --- | --- | --- |
| Enhance, Brainstorm, Variation (prompt yönetmeni) | Ollama (LM Studio da olur) | Kendiliğinden (ücretli anahtar yoksa) |
| Görsel ve alan düzenleme | ComfyUI | Model menüsü → **Local image (ComfyUI)** |
| 2–5 saniyelik video | ComfyUI + Wan 2.2 | Model menüsü → **Local video (ComfyUI)** |

## Nasıl çalışır?

Üst çubuktaki **Local AI** düğmesi (ya da **AI settings → Local models**) üç adımlık kurulum ekranını açar. Düğmedeki nokta durumu gösterir:

| Nokta | Anlamı |
| --- | --- |
| Yeşil | Hazır |
| Mor | Başlıyor |
| Sarı | Bir motor kapalı |
| Kırmızı | İlgilenmen gereken bir sorun var |

İndirme sürerken düğmede yüzde görünür.

**1. Motorlar.** Modelleri iki ücretsiz program çalıştırır: metin için Ollama, görsel ve video için ComfyUI. Her biri için bir kart var:

- **Install**: Resmi sürümü (Ollama yaklaşık 1,7 GB, ComfyUI yaklaşık 2,1 GB) Banana Studio'nun kendi klasörüne indirir, açar ve başlatır. Bilgisayardaki başka hiçbir şeyi değiştirmez.
- **Start / Stop**: Motoru başlatır ve durdurur.
- **Start with Banana Studio**: Açıksa motor uygulama açılınca kendiliğinden başlar, uygulama kapanınca kapanır.
- Bilgisayarda Ollama uygulaması ya da ComfyUI Desktop zaten kuruluysa uygulama onu bulur ve sadece **Start** gösterir.
- **Already have ComfyUI portable?** bölümünden mevcut bir ComfyUI klasörünü gösterebilirsin; yeniden indirme yapılmaz.
- Otomatik ComfyUI kurulumu Windows ve NVIDIA ekran kartı ister. Diğer bilgisayarlarda kart, ComfyUI Desktop'ın resmi indirme sayfasını açar. Kurduktan sonra **Check again**'e bas; uygulama onu bulur ve başlatır.

**2. Modeller.** Uygulama bilgisayarının ekran kartını, ekran kartı belleğini ve RAM'ini okur, her iş için bir model önerir.

- İndirme boyutunu ve diskteki boş alanı gösterir.
- İndirmeler arka planda sürer. Hız ve kalan süre görünür, **Cancel** ile durdurabilirsin.
- Çöp kutusu modeli diskten siler.
- Önerilen model zaten yüklüyse uygulama onu kendisi seçer. **Stop using** ile bıraktığın modeli bir daha kendiliğinden seçmez.
- Bilgisayardaki ComfyUI portable klasörünü (ana klasör, Masaüstü, İndirilenler, Belgeler) kendisi bulur.

**Hugging Face'ten daha fazla model.** Modeller adımının altındaki **More models from Hugging Face** bölümü Hugging Face'te arama yapar.

- **Text models** sekmesi GGUF metin modellerini listeler (Qwen, Gemma, Mistral…). Her sonuçta indirme sayısı, beğeni, lisans ve görsel okuyup okumadığı görünür.
- Metin modellerinde boyut (quantization) seçilir. Uygulama bilgisayarına göre birini önerir ve her birinin *Runs well*, *Runs slowly* ya da *Too large* olduğunu yazar.
- **Image models** sekmesi tek dosyalık SDXL checkpoint'lerini listeler (Juggernaut, RealVis, Illustrious, Lightning…). LoRA, ControlNet ve yetişkin içerik işaretli modeller listede çıkmaz.
- **Install** modeli indirir; ilerleme ve bildirimler diğer indirmelerle aynıdır. Kurulan model listede *Installed* olur ve AI ayarlarındaki listede seçilebilir.
- Görsel modeli inince yazı modeli modelin sayfasını (model kartını) okur: adım sayısını, CFG'yi, sampler'ı, tetikleyici kelimeleri ve kalite ifadelerini oradan alır. Kart bir şey söylemiyorsa modelin adına göre güvenli varsayılanlar kullanılır. Ayarlar kartta *settings read from the model card* ya da *default settings* olarak görünür; **Read model card** ile yeniden okutabilirsin.

**3. Hazır.** Model menüsünden yerel modelleri seç. Üretim düğmesinde *Free · this computer* yazar.

Enhance, Brainstorm ve Variation için ayrıca seçim gerekmez. Kayıtlı yazı modeli bir anahtar istiyorsa ve o anahtar yoksa, bu özellikler yerel yazı modeline geçer. Ücretli bir anahtar eklersen kayıtlı model kullanılır. Her zaman yerel model istersen AI Text Model'de **Local model** seç.

**Bildirimler.** Her değişiklik sağ üstteki zil listesine bildirim olarak düşer:

- indirme başladı, bitti, hata verdi ya da iptal edildi
- motor kuruluyor, başlıyor, çalışıyor ya da beklenmedik şekilde kapandı
- model seçildi ya da silindi

**Prompt yönetmeni.** Yerel metin modeli, yerel görsel ve video modellerinin aldığı her promptu yazar. Seçili modelin profiline göre yazar: cümle mi etiket mi istediğine, uzunluğuna, neyi iyi yaptığına.

- **İki adımda çalışır.** Önce taslağını İngilizce bir sahne özetine çevirir ve ana konuyu (ejderha, kadın, tabela…) belirler. Sonra bu özetten modele uygun promptu yazar. Türkçe yazman sorun değil.
- **Kontrol eder.** Yazılan prompt İngilizce mi, ana konu duruyor mu, model etiket istiyorsa etiket mi, uzunluk uygun mu, bakar. Tutmayan cevabı bir kez yeniden yazdırır. Etiket listelerini tekrarsız ve sınırda keser.
- **Görünen yazı korunur.** Tırnak içinde istediğin yazı (örnek: `"AÇIK"`) kendi dilinde kalır.
- **Alan düzenlemede** yalnızca seçili alanda ne olacağı tarif edilir. **Wan videoda** tek bir hareket ve tek kamera hareketi tarif edilir.
- Uygulama modelin kalite ifadelerini, tetikleyici kelimelerini ve negatif promptunu kendisi ekler. FLUX negatif prompt kullanmaz. Wan, eğitildiği resmi negatif promptla çalışır.
- Önerilen yönetmen modelleri Qwen 3.5, Qwen3-VL Instruct ve Gemma 4 ailesindendir; hepsi görsel okuyabilir. Ne kadar büyük model seçersen promptlar o kadar iyi olur.

**Hız.** Yazı modeli hızlı kalsın diye uygulama şunları kendisi yapar:

- **Modeli ekran kartında tutar.** Bağlam boyutunu isteğe göre seçer (çoğu istekte 4096). Böylece model tamamen kartta çalışır. Yüklü model zaten yeterince büyük bağlamla açıksa onu olduğu gibi kullanır; boyut değişince model baştan yüklenir.
- **Modeli sıcak tutar.** Model son kullanımdan sonra 30 dakika yüklü kalır. Prompt kutusuna tıkladığında arka planda yüklenir, ilk Enhance beklemez. RTX 4060'ta yüklü bir 7B model 70 kelimelik promptu yaklaşık 1,5 saniyede yazar.
- **Az istek yapar.** İngilizce taslaklar çeviri adımını atlar. Aynı taslak için sahne özeti hatırlanır; Variation ve yeniden Enhance onu tekrar istemez.
- **Yazarken gösterir.** Enhance sırasında prompt yazıldıkça durum satırının altında görünür.
- **Ekran kartını paylaştırır.** 16 GB'tan küçük kartlarda yazı modeli ile ComfyUI sırayla çalışır. Görsel ya da video başlamadan yazı modeli kartı boşaltır. Yazı modeli yüklenmeden önce boşta olan ComfyUI modellerini RAM'e alır; çalışan bir üretime dokunulmaz.
- **Hep düşünen modelleri durdurur.** Bazı modeller (örneğin `qwen3-vl:8b`, aslında `8b-thinking`) her cevaptan önce uzun uzun düşünür ve kapatma ayarını dinlemez. Böyle bir model seçilemez; listede *Always thinks* yazar ve yerine `-instruct` sürümü önerilir. Tanınmayan bir model yalnızca düşünmeye başlarsa istek birkaç saniyede durdurulur.

## Kendin test et

### Hazırlık

Ollama'yı ve ComfyUI'yi **kapalı** bırak; uygulama onları kendisi açacak. Sonra uygulamayı bu daldan derleyip aç:

```powershell
npm ci --ignore-scripts; npm run build; npm run build:desktop
```

```powershell
node scripts/fetch-node-runtime.mjs; node scripts/package-windows.mjs
```

Ardından `.build/staging-windows/Banana Studio/` içindeki **Banana Studio.exe** dosyasını aç.

### Kontrol listesi

| # | Adım | Beklenen |
| --- | --- | --- |
| 1 | Üst çubukta **Local AI** düğmesine bas | Üç adımlı kurulum açılır: ekran kartın, iki motor kartı, önerilen modeller. |
| 2 | Metin motorunda **Start** | Kart *Starting…* olur, ardından *Running*. Zile *Starting Ollama…* ve *Ollama is running* düşer. |
| 3 | ComfyUI kartında **Already have ComfyUI portable?** bölümüne ComfyUI klasörünün yolunu yaz (örnek: `C:\ComfyUI_windows_portable`) ve **Use folder**'a bas | *ComfyUI folder saved* bildirimi gelir, kart *Stopped* olur. |
| 4 | **Start** | İlk açılış biraz sürer. Kart *Running* olur, üst çubukta *Local AI · ready* (yeşil) yazar. |
| 5 | Uygulamayı kapat, yeniden aç | İki motor kendiliğinden başlar. Kapatınca ikisi de kapanır; Görev Yöneticisi'nde ollama veya python kalmaz. |
| 6 | Görev Yöneticisi'nden ComfyUI'nin python işlemini kapat | Üst çubuk kırmızı olur: *needs attention*. Zile *ComfyUI stopped unexpectedly* düşer. **Try again** ile geri gelir. |
| 7 | Bir modelde **Download**'a bas (örnek: Qwen 3.5 2B, 2,7 GB) | Yüzde, hız ve kalan süre görünür. Pencereyi kapatınca üst çubukta *Downloading … %* devam eder. Bitince bildirim gelir. |
| 8 | İndirme sürerken **Cancel**'a bas | *download cancelled* bildirimi gelir. |
| 9 | Modeli çöp kutusuyla sil | Onay sorulur, *deleted* bildirimi gelir. |
| 10 | **Local image (ComfyUI)** seç, Türkçe prompt yaz, **Enhance**'e bas ve üret. AI Text Model'i değiştirme. | Anahtar olmadan kısa bir İngilizce prompt gelir. SDXL'de üretim yaklaşık 40 saniye sürer. |
| 11 | Bir görselde alan seçip düzenleme iste | Yalnızca seçili alan değişir, kenarlar yumuşak geçer. |
| 12 | **Local video (ComfyUI)** seç, prompt yaz ve üret | 480p, 3 saniyelik video yaklaşık 2,5 dakika sürer. |
| 13 | **More models from Hugging Face** → **Image models**, `juggernaut lightning` ara, bir dosyada **Install** | İndirme biter, *Reading the model card* yazar, sonra kartta *settings read from the model card* görünür (6 adım civarı). |
| 14 | O modeli seç, `dağların üstünde uçan bir ejderha, gün batımı` yazıp **Enhance**'e bas | Ejderhayı anlatan İngilizce bir prompt gelir. Anime (Illustrious, Animagine) modellerde virgülle ayrılmış etiketler gelir, `1girl` eklenmez. |
| 15 | **Text models** sekmesinde `qwen` ara, önerilen boyutu kur | Kurulan model yazı modeli olarak seçilebilir. |
| 16 | İstersen sıfırdan kurulum: **Stop using it** ile klasörü bırak, sonra **Install · 2.1 GB** | İndirme, açma (*Unpacking*) ve başlatma kendiliğinden ilerler, her adımda bildirim gelir. Yaklaşık 2 GB indirir ve diskte 6–8 GB yer kaplar. |

### Sorun olursa

- **Needs attention**: Motor kartındaki hata satırları sebebini gösterir. **Try again** ile yeniden başlat.
- **Files missing**: Ollama modeli listeliyor ama dosyaları eksik. **Repair** ile ya da silip yeniden indirerek düzelir.
- **Yavaş üretim**: *Runs slowly* etiketli modeller ekran kartı belleğine sığmaz ve RAM'e taşar. Önerilen modeli kullan.
- **Always thinks**: Bu model her cevaptan önce düşünür, çok yavaştır ve çoğu zaman prompt yazmaz. Yanında önerilen `-instruct` sürümünü indir.
- **Started outside Banana Studio**: Motoru sen ya da başka bir program açmış. Uygulama onu kullanır ama kapatmaz; kendi penceresinden ya da sistem tepsisinden kapat.
