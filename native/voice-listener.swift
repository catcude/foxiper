import AVFoundation
import Speech
import Foundation

final class Listener: NSObject {
    private let recognizer = SFSpeechRecognizer(locale: Locale.current)
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var restarting = false
    private var lastLevelReport = Date.distantPast
    private let pauseLock = NSLock()
    private var paused = false

    func setPaused(_ value: Bool) {
        pauseLock.lock()
        paused = value
        pauseLock.unlock()
    }

    private var isPaused: Bool {
        pauseLock.lock()
        defer { pauseLock.unlock() }
        return paused
    }

    func start() {
        guard let recognizer = recognizer else { report("This Mac has no speech recognizer for its current language."); return }
        SFSpeechRecognizer.requestAuthorization { status in
            guard status == .authorized else { self.report("Speech recognition permission was not granted."); return }
            AVAudioApplication.requestRecordPermission { allowed in
                guard allowed else { self.report("Microphone permission was not granted."); return }
                guard recognizer.supportsOnDeviceRecognition else { self.report("On-device speech recognition is unavailable for the current language. Foxiper did not send audio online."); return }
                DispatchQueue.main.async { self.listen(recognizer) }
            }
        }
    }

    private func listen(_ recognizer: SFSpeechRecognizer) {
        if restarting { return }
        restarting = true
        do {
            let request = SFSpeechAudioBufferRecognitionRequest()
            request.shouldReportPartialResults = true
            request.requiresOnDeviceRecognition = true
            self.request = request
            let input = engine.inputNode
            input.removeTap(onBus: 0)
            let format = input.outputFormat(forBus: 0)
            input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self, weak request] buffer, _ in
                guard let self else { return }
                self.reportLevel(buffer)
                if !self.isPaused { request?.append(buffer) }
            }
            engine.prepare()
            try engine.start()
            report("READY")
            task = recognizer.recognitionTask(with: request) { result, error in
                if self.isPaused { return }
                if let result = result {
                    let transcript = result.bestTranscription.formattedString.replacingOccurrences(of: "\n", with: " ")
                    self.report((result.isFinal ? "TEXT\t" : "PARTIAL\t") + transcript)
                    if result.isFinal { self.restart(recognizer) }
                } else if let error = error {
                    self.report("ERROR\t" + error.localizedDescription)
                    self.restart(recognizer)
                }
            }
        } catch { report("ERROR\t" + error.localizedDescription); restart(recognizer) }
    }

    private func restart(_ recognizer: SFSpeechRecognizer) {
        guard restarting else { return }
        restarting = false
        task?.cancel(); task = nil
        request?.endAudio(); request = nil
        if engine.isRunning { engine.stop() }
        engine.inputNode.removeTap(onBus: 0)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.listen(recognizer) }
    }

    private func reportLevel(_ buffer: AVAudioPCMBuffer) {
        let now = Date()
        guard now.timeIntervalSince(lastLevelReport) >= 0.25 else { return }
        lastLevelReport = now
        guard let samples = buffer.floatChannelData?.pointee else { report("LEVEL\t0"); return }
        let count = Int(buffer.frameLength)
        guard count > 0 else { report("LEVEL\t0"); return }
        var sum = 0.0
        for index in 0..<count { let value = Double(samples[index]); sum += value * value }
        report("LEVEL\t" + String(format: "%.5f", sqrt(sum / Double(count))))
    }

    private func report(_ text: String) {
        print(text, terminator: "\n")
        fflush(stdout)
    }
}

let listener = Listener()
listener.start()
DispatchQueue.global(qos: .userInitiated).async {
    while let command = readLine() {
        if command == "PAUSE" { listener.setPaused(true) }
        else if command == "RESUME" { listener.setPaused(false) }
    }
}
RunLoop.main.run()
