# Photo sharing compatibility update

When Facebook or another target ignores photo attachments in a combined caption/photo share, use the separate **Share photos** button. It sends only JPEG image files through the device's native share sheet, with no title, text, or URL in the payload. For Facebook, first select **Copy recap**, then **Share photos** and paste the text into your post. You can share one memory's photos or an entire day's photos. **Share recap + photos** is still available for compatible targets.

Facebook and the phone may restrict which share targets receive images or how many are accepted. If Facebook still does not accept the images, open the Facebook app and select your original photos there, then paste the copied recap. A PWA cannot force Facebook to accept a native share payload.

No changes to saved memories, trip data, or backups. Service worker cache v13. 73 automated tests passed, including a simulated native share payload verifying files only, with no text or URL. Actual Facebook acceptance still needs mobile testing.
