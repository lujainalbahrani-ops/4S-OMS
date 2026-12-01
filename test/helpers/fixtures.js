"use strict";

/** Tiny synthetic files for upload tests. No real photos or personal data. */

// 1x1 transparent PNG.
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

module.exports = {
  png: () => Buffer.from(PNG_BASE64, "base64"),
  jpeg: () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from("JFIF\0fake-jpeg-body"), Buffer.from([0xff, 0xd9])]),
  webp: () => Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x1a, 0, 0, 0]), Buffer.from("WEBPVP8 fake")]),
  textPretendingToBeImage: () => Buffer.from("this is not an image, despite the .jpg name"),
};
