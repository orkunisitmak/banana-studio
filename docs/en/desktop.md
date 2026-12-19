# Install and use Banana Studio

[Home](../../README.md) · [Türkçe](../tr/desktop.md) · [User guide](guide.md) · [Keys](models.md)

## Mac: download and open

The current release is **v0.1.2** and requires **macOS 13.5 or later**. It includes its own runtime: you do not install Node.js, Supabase, Vercel or a database.

1. In the Apple menu, open **About This Mac**. If it says **Chip: Apple M…**, choose Apple Silicon; if it says **Intel**, choose Intel.
2. Download the matching file:

   | Mac | Download |
   | --- | --- |
   | Apple Silicon — M1 and newer | [Banana-Studio-0.1.2-macos-arm64.zip](https://github.com/orkunisitmak/banana-studio/releases/download/v0.1.2/Banana-Studio-0.1.2-macos-arm64.zip) |
   | Intel | [Banana-Studio-0.1.2-macos-x64.zip](https://github.com/orkunisitmak/banana-studio/releases/download/v0.1.2/Banana-Studio-0.1.2-macos-x64.zip) |

3. Double-click the zip, then drag **Banana Studio.app** into **Applications**. Open it from there.
4. These community builds are not notarized by Apple. After trying to open the app, if macOS blocks it, go to **System Settings → Privacy & Security → Open Anyway** for Banana Studio and complete the system confirmation. Follow [Apple's instructions](https://support.apple.com/102445); leave system-wide protections enabled.
5. The local gallery opens. No Google sign-in or Banana Studio account is needed.

**Checkpoint:** you can see **Local workspace · This computer**, an empty gallery and the generation controls. Download the release zip, not GitHub's **Source code** zip, if you just want to use the app.

## Add the keys you need

1. Select **Provider keys** in the top bar, or **Banana Studio → Provider API Keys…** in the Mac menu.
2. Create a key with your chosen provider using the [provider links](models.md). The provider may require billing or model access before it accepts requests.
3. Paste it into the matching field and select **Save**. Do not paste API keys into the generation prompt.
4. In **AI settings → Provider routing**, match each model you use to a saved provider, including any text models for Enhance or Brainstorm.

On builds with the [current catalog](models.md), one fal.ai key covers the default image, creative text and video routes except MAGI-2, which requires EvoLink. **Muse Video 2** works only through fal.ai. **Image Enhance**, **Video Enhance** and **Brainstorm** default to **GPT-6.3 Astra / High**. You can choose a different model for each or skip these tools and write prompts directly.

To use OpenAI alone for images and text, select OpenAI for Sunburst and Astra, then choose Astra as the global text model. GPT-6.2 Sol is also available through OpenAI with its own routing setting. Check your release notes if your installed version has different model choices.

**Checkpoint:** a saved field says **Saved in Keychain** when you reopen it. Blank fields keep an existing key; the **Remove** checkbox clears only that provider's saved key. Keys are stored in macOS Keychain and are not sent to a Banana Studio cloud account.

## Save, back up and update

| What | Where / how |
| --- | --- |
| Gallery, folders, references, templates and job records | Local SQLite database and media under `~/Library/Application Support/Banana Studio/` |
| API keys | macOS Keychain, separate from the gallery and app bundle |
| Find local data | **File → Open Local Data Folder** |
| Export a result | Download it from the gallery |
| Back up the workspace | Quit the app, then back up the whole local data folder. Include media as well as the database. |
| App updates | Sparkle checks the signed GitHub feed. Use **Banana Studio → Check for Updates…** for a manual check. |

Keep the application open during generation; minimizing it is fine. Let running jobs finish before quitting or installing an update. The app verifies signed feeds and update archives before extraction. Your workspace and Keychain items live outside the app bundle and are retained across updates. macOS may ask for renewed Keychain permission after a community update; check that the request names Banana Studio.

The local database is not separately encrypted; macOS account protection, FileVault and your backup settings protect local files. Reinstalling the app is not a gallery backup. AI generation still sends selected prompts and references to the chosen provider. [Full data policy](../../SECURITY.md).

## Windows: download and open

1. Download [Banana-Studio-0.1.2-windows-x64.zip](https://github.com/orkunisitmak/banana-studio/releases/download/v0.1.2/Banana-Studio-0.1.2-windows-x64.zip) for Windows 10/11 on 64-bit Intel/AMD PCs.
2. Choose **Extract all**. Keep the entire extracted **Banana Studio** folder together; do not run the executable inside the zip or move only the `.exe`.
3. Open **BananaStudio.exe**. Node.js, .NET and the local database are bundled. The app requires Microsoft's **Edge WebView2 Runtime**, normally present on Windows 10/11; if the app reports it missing, install it from [Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/).
4. Use **Provider keys** (or **File → Provider API Keys…**) and add only the keys you need. They stay in **Windows Credential Manager**. No Supabase, Google login or cloud setup is needed.
5. Use the same Library, gallery, preview, image/video generation and edit controls as on Mac.

Release builds produced by the current release automation are **Authenticode-signed and timestamped**; release validation rejects unsigned, expired or mistimestamped executables and verifies the publisher identity. Check the executable's **Properties → Digital Signatures** and compare it with the publisher in `windows-update-manifest.json`. Older legacy community archives (such as the 0.1.2 download above) are unsigned and Windows may show an unrecognized-publisher warning for them. Only use archives from this repository's Releases; verify the published Authenticode signature, signed update manifest and SHA-256. Do not disable Windows security or use a package from a different source.

The local gallery is under `%LOCALAPPDATA%\Banana Studio\`. Open **File → Open Local Data Folder** to find it. Quit before backing up the whole folder. Keys are separate in Credential Manager. **File → Check for Updates…** downloads the Ed25519-signed update manifest and verifies its signature, expiry, monotonic version/sequence and publisher metadata. If an update is available, it downloads the archive, verifies its SHA-256 and extracts it under `%LOCALAPPDATA%\Banana Studio\updates\<version>` only after verifying the Authenticode signature of `BananaStudio.exe` and the payload metadata. Unsigned, expired, mistimestamped, mismatched or rollback artifacts are rejected before installation. Installation remains manual: quit the app and replace the application folder with the verified folder. Gallery and keys remain outside the application folder. If no signed manifest is available or verification fails, the app rejects the update and offers a manual GitHub Releases download; verify the executable's Digital Signatures and the published SHA-256 before using it. SHA-256 alone does not prove the publisher.

Mac and Windows use the same React interface and SQLite workspace code. Native menus, file dialogs and key vaults follow each operating system. The Windows package has build, Credential Manager and protected-edit integration checks on Windows CI; an interactive Windows UI session is still needed for a full release acceptance test. [Platform comparison and shortcuts](desktop-parity.md).

## Common questions

| Symptom | What to check |
| --- | --- |
| Mac says the app cannot be opened | Download the right architecture, move it to Applications, then follow the app-specific Open Anyway flow above. |
| A model says its provider is not configured | Save a key for the selected provider, or explicitly select a supported provider you have. For example, a Gemini key can run Nano on Google Gemini but not on the fal.ai route. |
| Brainstorm fails after image generation worked | The image model and text model may use different providers. Check **AI settings**. |
| The key is saved but a request is rejected | Check provider billing, available credits, model permissions, limits and the exact error. |
| The gallery looks different from your web account | Mac and hosted web workspaces store separate data. |
| You downloaded the source zip | Use the architecture-specific application zip on the [release page](https://github.com/orkunisitmak/banana-studio/releases/latest). |

Developers: [build a development app](development.md#build-the-mac-app). Maintainers: [signed release procedure](../RELEASING.md).
