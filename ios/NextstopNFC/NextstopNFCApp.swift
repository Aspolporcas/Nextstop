import SwiftUI

@main
struct NextstopNFCApp: App {
    @StateObject private var reader = NFCReader()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(reader)
        }
    }
}
