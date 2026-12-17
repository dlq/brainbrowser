// SPDX-License-Identifier: AGPL-3.0-or-later
#import <Accessibility/Accessibility.h>
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#import <WebKit/WebKit.h>
#include <poll.h>

// A single nonactivating window, no persistent website data. Only the
// observer's pipe can advance the case, so snapshots cannot race updates.
static int runWebView(NSURL *url) {
  [NSApplication sharedApplication];
  [NSApp setActivationPolicy:NSApplicationActivationPolicyProhibited];
  [NSApp finishLaunching];
  NSRect rect = NSMakeRect(0, 0, 900, 660);
  NSWindow *window = [[NSWindow alloc] initWithContentRect:rect
    styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
  WKWebViewConfiguration *config = [WKWebViewConfiguration new];
  config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
  WKWebView *web = [[WKWebView alloc] initWithFrame:rect configuration:config];
  window.contentView = web;
  [window orderBack:nil];
  [web loadRequest:[NSURLRequest requestWithURL:url]];
  NSDate *end = [NSDate dateWithTimeIntervalSinceNow:20];
  struct pollfd input = { STDIN_FILENO, POLLIN, 0 };
  while (end.timeIntervalSinceNow > 0) {
    [[NSRunLoop mainRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.04]];
    NSString *phase = web.title;
    if ([phase isEqual:@"done"]) return 0;
    if ([phase hasPrefix:@"error "]) { NSLog(@"%@", phase); return 1; }
    [web accessibilityChildren];
    if (poll(&input, 1, 0) > 0) {
      if (getchar() != '+') return 1;
      [web evaluateJavaScript:@"window.next()" completionHandler:nil];
    }
  }
  NSLog(@"Timed out during %@", web.title);
  return 1;
}

static id attribute(id element, NSString *key) {
  CFTypeRef result = NULL;
  AXUIElementCopyAttributeValue((__bridge AXUIElementRef)element, (__bridge CFStringRef)key, &result);
  return CFBridgingRelease(result);
}

// AXWindows may return the application itself for a nonactivating host.
// Ask this child alone for a point within its web view, then follow
// parents only as far as the WebKit document.
static id webArea(AXUIElementRef app) {
  AXUIElementRef hit = NULL;
  CGFloat y = NSScreen.screens.firstObject.frame.size.height - 480;
  if (AXUIElementCopyElementAtPosition(app, 60, y, &hit) != kAXErrorSuccess) return nil;
  id node = CFBridgingRelease(hit);
  for (int i = 0; node && i < 10; i++) {
    if ([attribute(node, @"AXRole") isEqual:@"AXWebArea"]) return node;
    node = attribute(node, @"AXParent");
  }
  return nil;
}

static void notified(AXObserverRef observer, AXUIElementRef element, CFStringRef event, void *context) {
  (void)observer;
  if (!CFEqual(event, kAXValueChangedNotification)) return;
  NSMutableArray *changes = (__bridge NSMutableArray *)context;
  id node = (__bridge id)element;
  id title = attribute(node, @"AXTitle");
  id value = attribute(node, @"AXValue");
  if (title && value) [changes addObject:@[title, value]];
}

static void collect(id node, NSMutableArray *nodes, int depth, NSMutableArray *sliders) {
  if (depth > 16 || nodes.count > 100) return;
  NSMutableDictionary *entry = [NSMutableDictionary new];
  for (NSString *key in @[@"AXRole", @"AXSubrole", @"AXTitle", @"AXFocused", @"AXKeyShortcutsValue",
                         @"AXValue", @"AXValueDescription", @"AXMinValue", @"AXMaxValue",
                         @"AXARIALive", @"AXARIAAtomic"]) {
    id value = attribute(node, key);
    if (value && ![value isEqual:@""]) entry[key] = value;
  }
  entry[@"depth"] = @(depth);
  if (entry[@"AXKeyShortcutsValue"] || [entry[@"AXRole"] isEqual:@"AXSlider"]) {
    // WebKit maps aria-description to AXCustomContent on macOS.
    NSData *data = attribute(node, @"AXCustomContent");
    NSSet *classes = [NSSet setWithArray:@[NSArray.class, NSDictionary.class, AXCustomContent.class,
      NSAttributedString.class, NSString.class]];
    NSArray *items = data ? [NSKeyedUnarchiver unarchivedObjectOfClasses:classes fromData:data error:NULL] : nil;
    for (AXCustomContent *item in items) {
      if (item.importance == AXCustomContentImportanceHigh) entry[@"readout"] = item.value;
    }
  }
  [nodes addObject:entry];
  if ([entry[@"AXRole"] isEqual:@"AXSlider"]) [sliders addObject:node];
  for (id child in attribute(node, @"AXChildren")) collect(child, nodes, depth + 1, sliders);
}

static int observe(NSURL *executable, NSURL *url) {
  if (!AXIsProcessTrusted()) {
    NSLog(@"macOS Accessibility permission unavailable. No settings were changed.");
    return 2;
  }
  NSPipe *pipe = [NSPipe pipe];
  NSTask *host = [NSTask new];
  host.executableURL = executable;
  host.arguments = @[url.absoluteString, @"--host"];
  host.standardInput = pipe;
  NSError *error;
  if (![host launchAndReturnError:&error]) { NSLog(@"%@", error); return 1; }
  AXUIElementRef app = AXUIElementCreateApplication(host.processIdentifier);
  NSString *previous = nil;
  AXObserverRef observer = NULL;
  NSMutableArray *changes = [NSMutableArray new];
  NSMutableArray *sliders = [NSMutableArray new];
  while (host.running) {
    @autoreleasepool {
      [[NSRunLoop mainRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.08]];
      if (!host.running) break;
      id web = webArea(app);
      NSString *phase = web ? attribute(web, @"AXDescription") : nil;
      if (![phase hasPrefix:@"probe "] || [phase isEqual:previous]) continue;
      previous = phase;
      [[NSRunLoop mainRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.2]];
      NSMutableArray *nodes = [NSMutableArray new];
      collect(web, nodes, 0, observer ? nil : sliders);
      if (!observer && sliders.count) {
        // Only watch the two sliders in our child's web content process.
        pid_t pid;
        if (AXUIElementGetPid((__bridge AXUIElementRef)sliders.firstObject, &pid) ||
            AXObserverCreate(pid, notified, &observer)) return 1;
        CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(observer), kCFRunLoopDefaultMode);
        for (id slider in sliders) {
          if (AXObserverAddNotification(observer, (__bridge AXUIElementRef)slider,
              kAXValueChangedNotification, (__bridge void *)changes)) return 1;
        }
      }
      NSDictionary *snapshot = @{@"phase": [phase substringFromIndex:6], @"nodes": nodes, @"changes": changes};
      NSData *json = [NSJSONSerialization dataWithJSONObject:snapshot options:0 error:NULL];
      if (!json) return 1;
      fwrite(json.bytes, 1, json.length, stdout);
      putchar('\n');
      [changes removeAllObjects];
      [pipe.fileHandleForWriting writeData:[@"+" dataUsingEncoding:NSUTF8StringEncoding]];
    }
  }
  if (observer) {
    CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(observer), kCFRunLoopDefaultMode);
    CFRelease(observer);
  }
  CFRelease(app);
  return host.terminationStatus;
}

int main(int argc, const char **argv) {
  @autoreleasepool {
    if (argc < 2) return 1;
    NSURL *url = [NSURL URLWithString:[NSString stringWithUTF8String:argv[1]]];
    if (![url.host isEqual:@"127.0.0.1"] || ![url.scheme isEqual:@"http"]) return 1;
    if (argc == 3 && strcmp(argv[2], "--host") == 0) return runWebView(url);
    return observe([NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[0]]], url);
  }
}
