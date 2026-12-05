# Taşdemir Emlak Sözleşme Programı

GitHub Pages üzerinde çalışan, telefona/tablete uygulama olarak eklenebilen (PWA) emlak sözleşme programı.

## Dosya yapısı
- `index.html` — uygulama arayüzü
- `assets/app.css` — tüm görünüm (ekran, yazdırma, mobil)
- `assets/app.js` — sözleşme metinleri, kayıt, Firebase, PDF, imza
- `sw.js` — çevrimdışı açılış için önbellek (önce ağ, sonra önbellek)
- `manifest.webmanifest`, ikonlar ve `tasdemir-sozlesme-logo.jpg`
- `emlak-sozlesme-programi.html` — eski tek dosyalık sürüm (kullanılmıyor)

## Yükleme
1. Dosyaları `assets` klasörüyle birlikte reponun ana dizinine yükleyin.
2. GitHub > Settings > Pages > Source: Deploy from a branch > Branch: main > Folder: / root > Save.
3. Link: `https://ufukcicek81.github.io/emlaksozlesme/`

Yeni sürüm yüklerken `index.html` ve `sw.js` içindeki `20261025` sürüm etiketini değiştirin; uygulama kendini otomatik günceller.

## Güncelleme 20261025 — yeni arayüz ve hata düzeltmeleri
- Yeni arayüz: masaüstünde sol menü + canlı önizleme, mobilde alt menü ve tam ekran önizleme.
- Sözleşme hazırlama 3 adım: Taraflar & Taşınmaz → Şartlar → İmza.
- Arşivde arama, türe göre filtre, JSON yedek indir/yükle; cari kayıtlarda arama ve filtre.
- Kontroller: eksik alanlar, geçersiz T.C. kimlik no, tahliye taahhüdü tarih uyarısı, yasal hizmet bedeli üst sınırı hesaplama.
- PDF: okunur yazı boyutu, kenar boşluğu, sayfalar satır/madde sınırından bölünür.
- **Güvenlik düzeltmesi:** Eski sürüm giriş e-postası ve şifresini her sözleşme kaydına (cihaz + Firebase) yazıyordu. Artık yazılmıyor; mevcut kayıtlardan da otomatik temizleniyor. Eski sürümü kullanan tüm hesapların şifresini değiştirin.
- Kayıtlı sözleşme düzenlenip kaydedilince yeni numarayla kopya oluşması düzeltildi.
- Kaydettikten sonra form sıfırlanmaz; aynı sözleşme yazdırılabilir/paylaşılabilir. Yeni sözleşme için "Yeni" butonu kullanılır.
- "Kiracıya ait" gibi yazılı değerlerin tutar alanlarında silinmesi düzeltildi.
- Kira kaydından tahliye oluştururken kira sözleşmesindeki imzalar artık taşınmıyor.
- Yönetici danışman filtresi açıkken cari kaydı açma/silmenin yanlış kaydı seçmesi düzeltildi.

## Firebase güvenlik kuralları (firestore.rules)
1. Firebase Console > emlak-sozlesmem > Firestore Database > **Kurallar (Rules)**.
2. Oradaki metni tamamen silin, bu repodaki `firestore.rules` dosyasının içeriğini yapıştırın, **Yayınla (Publish)**.
3. Firestore > Veri > `kullanicilar` koleksiyonunda kendi hesabınızın `rol: "admin"` ve `aktif: true` olduğundan emin olun.

Kuralların sağladıkları:
- Yalnızca giriş yapmış ve yöneticinin onayladığı (aktif) hesaplar veri görebilir.
- Kendi kendine kayıt olan hesap "onay bekliyor" olarak açılır; yönetici Kullanıcılar ekranında "Onayla" der.
- Kimse kendi rolünü yönetici yapamaz veya kendini aktif edemez.
- Sözleşmeleri tüm danışmanlar görür ve düzenler; "hazırlayan" bilgisi değiştirilemez, yalnızca hazırlayan veya yönetici silebilir.
- Kasa/cari kayıtlarını danışman yalnızca kendisininkini görür; yönetici hepsini.
- Portföy ve müşteriler ofiste ortaktır; yalnızca ekleyen veya yönetici siler.
- Tanımlı olmayan koleksiyonlara erişim kapalıdır.

## Sabit APK imza anahtarı
`android/release.keystore` şifreli anahtar dosyasıdır. Şifresi GitHub'da gizli değişken olarak saklanır:
GitHub > repo > Settings > Secrets and variables > Actions > **New repository secret**
- Name: `ANDROID_KEYSTORE_PASSWORD`
- Secret: (size ayrıca iletilen şifre)

Bu şifre tanımlıysa her APK aynı anahtarla imzalanır; yeni sürüm eskisinin üzerine kurulur, telefondaki veriler korunur.
Şifreyi güvenli bir yerde saklayın; kaybolursa yeni anahtara geçmek için uygulama bir kez kaldırılıp kurulmalıdır.
