package co.tay.app.feature.capture

import co.tay.app.data.remote.dto.SpeechConfig

/** How a voice capture will run (multilingual voice contract §6, steps 2-3). */
enum class VoiceMode {
    /** Record audio with `AudioRecord` and upload it for server transcription. */
    Server,
    /** Dictate with the device's `SpeechRecognizer`, in the explicitly selected language. */
    OnDevice,
    /** Server transcription is available but the user has not allowed it yet: show the consent dialog first. */
    ConsentNeeded,
    /** Auto-detect was selected but only on-device dictation is possible: the mic stays disabled (never defaults to English). */
    BlockedAutoOnDevice,
}

object VoicePlanner {
    /**
     * Pure decision, same semantics as the web client:
     *  - Server: config enabled, consent satisfied, language server-capable, online;
     *  - ConsentNeeded: enabled, online, language server-capable, consent not granted (and the user has not already said "Not now");
     *  - otherwise on-device, which is impossible for `auto` ([VoiceMode.BlockedAutoOnDevice]).
     *
     * @param config the cached `GET /ai/speech/config`; `null` (not loaded, offline, request failed) behaves as disabled.
     * @param serverBypassed the user declined consent this session, hit the monthly quota, or chose "Dictate on this device".
     */
    fun plan(config: SpeechConfig?, language: String, online: Boolean, serverBypassed: Boolean = false): VoiceMode {
        val server = config != null && config.enabled && online && !serverBypassed && serverCapable(config, language)
        return when {
            server && config!!.consent.satisfied -> VoiceMode.Server
            server -> VoiceMode.ConsentNeeded
            language == VoiceLanguages.AUTO || language.isBlank() -> VoiceMode.BlockedAutoOnDevice
            else -> VoiceMode.OnDevice
        }
    }

    /** Language is server-capable per contract §1, and (when the server lists its languages) offered by the server. */
    fun serverCapable(config: SpeechConfig?, language: String): Boolean {
        val code = language.ifBlank { VoiceLanguages.AUTO }
        if (!VoiceLanguages.isServerCapable(code)) return false
        val listed = config?.languages.orEmpty()
        if (listed.isEmpty()) return true
        val family = if (code.startsWith("en-")) "en-IN" else code // the server treats every en-* as English
        return family in listed
    }

    /** True when the language can be dictated on the device (everything except Auto). */
    fun onDeviceCapable(language: String): Boolean = language.isNotBlank() && language != VoiceLanguages.AUTO

    const val AUTO_BLOCKED_MESSAGE =
        "Auto-detect needs server transcription. Choose English, हिन्दी or मराठी to dictate on this device."

    /** Helper line under the language selector (voice mode). Null when the blocked-mode banner says it instead. */
    fun hint(mode: VoiceMode, language: String): String? = when (mode) {
        VoiceMode.Server ->
            (if (language == VoiceLanguages.AUTO) "The language is detected for you. " else "") + "Your recording is sent for transcription when you stop."
        VoiceMode.ConsentNeeded -> "Voice transcription needs your permission. You'll be asked when you tap the mic."
        VoiceMode.OnDevice ->
            if (!VoiceLanguages.isServerCapable(language)) "This language is dictated on this device only." else "Dictating on this device."
        VoiceMode.BlockedAutoOnDevice -> null
    }
}
