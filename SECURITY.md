# Security

## الإبلاغ الخاص

تجنّب نشر الثغرات وبياناتك الشخصية في التعليقات أو القضايا العامة. استخدم خيار الإبلاغ الخاص في تبويب الأمان إن كان متاحًا. إذا تعذّر ذلك، احتفظ بالتفاصيل الحساسة إلى أن تتوفر قناة خاصة موثوقة. لا ترسل مفاتيح أو ملفات تعريف أو مواقع حقيقية أو استجابات مزوّد تتضمن بياناتك.

## Reporting a security concern

Use [GitHub private vulnerability reporting](https://github.com/MURAD135/weather-intelligence/security/advisories/new) when available. If the private route is unavailable, withhold sensitive details until a verified private channel is available. Do not open public issues with private data. No testing against other users, production services or providers is requested.

Include the affected platform, public revision, expected behaviour and a minimal description using fictional or public locations. Exclude secrets, raw device logs, profiles, precise personal coordinates, signing data, screenshots containing private information and private archives.

## Scope

- The current code is a research preview. No version is certified for use as an emergency service, for operational decisions or as a stable release.
- The Pages demo is a static regional sample. It uses self-hosted assets, a restrictive content policy and no app credentials. Its data and native-hour sequence are pinned in code. Verification catches corrupt or inconsistent data relative to the code being run. A digest delivered by the same origin cannot authenticate a compromised origin.
- The native clients have a broader network surface and persistent storage. Review [privacy](PRIVACY.md), runtime permissions and provider terms before running them. The preview has no production signing key or trusted update channel.
- For native JSON weather responses, the client requires HTTP 200, an exact JSON media type with an optional UTF-8 charset, valid UTF-8 and a body of at most 512 KiB. It rejects redirects and partial content. The website has a separate, validated range protocol for one static archive.
- The optional Windows diagnostic response recorder accepts only 13 fixed public request forms across six test modes. It checks the mode, exact URI, GET method, HTTP 200 status and remaining allowance before accessing the response. This recorder saves admitted URLs and bodies locally. Ordinary launch does not activate it. Use an empty, private test profile and keep all captures off public channels.
- Review dependencies, retain the SDK and wrapper checksum checks and use a clean, trusted toolchain. Never commit personal configuration, package-signing material or QA outputs.
- The included local server binds to loopback and exposes only the atlas assets. Do not expose the development server to other devices.
- Security reports and regression checks do not establish scientific qualification. The release gate is intentionally fail-closed.
