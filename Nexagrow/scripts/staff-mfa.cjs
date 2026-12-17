// Run only in the staff member's private terminal. No network, file or database access.
const { randomBytes } = require('node:crypto');
const QRCode = require('qrcode');

async function enrollment(id) {
  if (!/^[a-f0-9]{24}$/.test(id)) throw new Error('Expected a 24-character staff user ID.');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const secret = Array.from(randomBytes(32), byte => alphabet[byte & 31]).join('');
  const uri = 'otpauth://totp/NexaGrow:' + id + '?issuer=NexaGrow&secret=' + secret +
    '&algorithm=SHA1&digits=6&period=30';
  return { qr: await QRCode.toString(uri, { type: 'terminal', small: true }), entry: { [id]: secret } };
}

if (require.main === module) {
  if (!process.stdout.isTTY || process.env.CI) {
    console.error('Use a private interactive terminal without output redirection.');
    process.exitCode = 1;
  } else {
    enrollment(process.argv[2]).then(({ qr, entry }) => {
      console.log('Scan privately with the staff authenticator. The QR and key are confidential.');
      console.log(qr);
      console.log('Merge this entry into the server-only ADMIN_TOTP_KEYS JSON in your secret manager.');
      console.log(JSON.stringify(entry));
      console.log('Clear terminal scrollback after provisioning. Never commit, log or share these values.');
    }).catch(() => {
      console.error('Could not create enrollment. Supply the staff user ID as 24 lowercase hexadecimal characters.');
      process.exitCode = 1;
    });
  }
}
module.exports = { enrollment };
