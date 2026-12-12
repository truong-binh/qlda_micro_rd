// Lưu file đính kèm của bước lên Cloudinary (chuyển từ config/cloudinary.js +
// routes/uploadRoutes.js của backend cũ).
const { v2: cloudinary } = require('cloudinary');
const config = require('../config');

const isCloudinaryConfigured = Boolean(
  config.cloudinaryCloudName && config.cloudinaryApiKey && config.cloudinaryApiSecret,
);

if (isCloudinaryConfigured) {
  cloudinary.config({
    cloud_name: config.cloudinaryCloudName,
    api_key: config.cloudinaryApiKey,
    api_secret: config.cloudinaryApiSecret,
    secure: true,
  });
}

// ẢNH -> resource_type 'image' (preview được); MỌI FILE KHÁC -> 'raw' để giữ nguyên
// đuôi & tên file khi tải về. (Cloudinary chặn phát PDF/ZIP theo đuôi file nếu bật
// "Restricted media types" — cấu hình ở Cloudinary, không né được từ code.)
function uploadBuffer(buffer, filename, mimetype) {
  const isImage = String(mimetype || '').startsWith('image/');
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: 'feelex-attachments',
        resource_type: isImage ? 'image' : 'raw',
        use_filename: true,
        unique_filename: true,
        filename_override: filename || undefined,
        timeout: 60000,
      },
      (error, result) => (error ? reject(error) : resolve(result)),
    );
    stream.end(buffer);
  });
}

// Tên file trong multipart bị busboy đọc theo latin1 -> tên tiếng Việt bị lỗi
// (mojibake). Thấy dấu hiệu đó thì giải mã lại sang UTF-8, rồi chuẩn hoá NFC.
const MOJIBAKE = /[À-ÿ][\u0080-¿]/;
function displayName(raw) {
  let name = String(raw || 'file');
  if (MOJIBAKE.test(name)) {
    const decoded = Buffer.from(name, 'latin1').toString('utf8');
    if (!decoded.includes('�')) name = decoded;
  }
  return name.normalize('NFC');
}

// public_id trên Cloudinary: bỏ dấu & ký tự lạ để URL sạch.
function asciiName(name) {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .replace(/[^\w.\- ]+/g, '_')
      .trim() || 'file'
  );
}

module.exports = { isCloudinaryConfigured, uploadBuffer, displayName, asciiName };
