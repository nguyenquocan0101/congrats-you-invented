# congrats-you-invented

Bạn chắc từng gặp mấy video 3D kiểu "Chúc mừng bạn đã phát minh ra…": bạn gặp một chuyện rắc rối, sửa được, rồi lại
hỏng kiểu khác, sửa tiếp, và tới câu cuối mới biết mình vừa "phát minh" ra cái gì. Bộ skill này giúp agent viết code
của bạn làm được video như vậy. Bạn nói tên món đồ, nó trả về một file mp4.

![Vài khung hình trong phim mẫu](docs/demo/overview.vi.webp)

*Phim mẫu, dựng bằng chính code trong repo này. Hình này không có tiếng, muốn nghe thì*
[tải phim có tiếng về](docs/demo/overview.vi.mp4?raw=true) (mp4, 3,4 MB).

[English](README.md)

## Bạn nhận được gì

- Một file mp4 dọc 1080×1920, 30 khung hình mỗi giây, có sẵn phụ đề và tiếng động.
- Cảnh 3D dựng hoàn toàn bằng code với three.js. Không cần biết Blender, cũng không cần phần mềm dựng phim.
- Cả project của phim. Bạn đổi một câu thoại thì mọi chuyển động tự chạy theo mốc giờ mới.

## Cài đặt

**Claude Code**, gõ ngay trong phiên chat:

```
/plugin marketplace add nguyenquocan0101/congrats-you-invented
/plugin install congrats-you-invented@congrats-you-invented
```

**Codex, Cursor và các agent khác:**

```
npx skills add nguyenquocan0101/congrats-you-invented
```

Lúc nó hỏi thì chọn cả năm skill nhé. Chúng dùng chung với nhau, còn phần code nằm trong skill `congrats-you-invented`.

## Nói gì với agent

> Làm cho mình một video kiểu "Chúc mừng bạn đã phát minh ra…" về khúc ống cong dưới bồn rửa. Dài một phút, tiếng
> Việt.

Agent sẽ kiểm tra máy của bạn, tra lại kiến thức, rồi đưa kịch bản cho bạn xem trước. Bạn chưa gật đầu thì nó chưa
dựng gì cả. Sau đó bạn cứ góp ý như đang nói với người dựng phim:

> Tắt tiếng thì không hiểu lỗi thứ hai là gì. Cho thấy mùi bốc ngược lên theo đường ống đi.

> Đây là file giọng đọc của mình, voice.wav. Chỉnh phim cho khớp với nó.

Mình có thử cài bộ skill cho hai agent chưa từng thấy repo này, mỗi agent chỉ nhận đúng một câu:

<table>
<tr>
<td width="50%"><img src="docs/demo/waterer.webp" alt="Vài khung hình trong clip máng uống cho gà"></td>
<td width="50%"><img src="docs/demo/scarecrow.webp" alt="Vài khung hình trong clip con bù nhìn"></td>
</tr>
<tr>
<td>"Làm cho mình một clip dọc khoảng 10 giây kiểu 'Chúc mừng bạn đã phát minh ra…' về cái máng uống nước tự động cho gà,
loại chai nước úp ngược trên cái đĩa. Tiếng Việt, có tiếng động, không cần giọng đọc."</td>
<td>"Làm cho mình một clip dọc khoảng 15 giây kiểu 'Chúc mừng bạn đã phát minh ra…' về con bù nhìn. Tiếng Anh, có tiếng
động, không giọng đọc." <em>(câu gốc viết bằng tiếng Anh)</em></td>
</tr>
</table>

Không ai trả lời hay sửa giúp chỗ nào, nên kịch bản cũng là tụi nó tự duyệt luôn. Clip đầu dài 11,5 giây, chưa tới 15
phút là xong. Clip sau dài 15,5 giây, hết 17 phút rưỡi. Cả hai đều làm trên laptop có RTX 3050.

## Bên trong có gì

| Skill | Để làm gì |
|---|---|
| `congrats-you-invented` | đi trọn đường từ ý tưởng tới mp4: kịch bản, mốc giờ, dựng cảnh, render, kiểm tra |
| `threejs-creature` | cua, gà mái, gà con, con quạ biết bay và một nhân vật người, làm sẵn, tạo dáng được, kèm cách tự dựng con vật khác bằng code |
| `threejs-water` | bể nước, ống nước, dòng chảy, bọt khí, nước bắn, nước đục dần |
| `threejs-motion` | chuyển động khớp từng chữ, camera bay một mạch, chữ 3D, nhãn, phụ đề |
| `video-sound-effects` | tiếng động tạo bằng Python, và cách trộn để không chữ nào bị lấn |

## Máy cần có

- [Node.js](https://nodejs.org) bản 20 trở lên. Riêng lệnh `npx skills` cần bản 22.20 trở lên.
- [ffmpeg](https://ffmpeg.org/download.html), gọi được từ dòng lệnh.
- Google Chrome. Dùng Chromium của Playwright cũng được.
- [Python 3](https://www.python.org/downloads/) có numpy và scipy, để làm phần tiếng và để kiểm tra phim.
- Card đồ họa thật. Không có thì vẫn ra hình, nhưng rất chậm.

## Tự render bằng tay

Mấy lệnh này dựng lại đúng phim mẫu ở trên: một tấm ghép mỗi giây một hình, phần tiếng, rồi cả phim.

```
cd skills/congrats-you-invented/starter
npm install
python -m pip install -r requirements.txt
node tools/render.mjs sheet "film.html?lang=vi" 0:20:1
python sounds.py vi
node tools/render.mjs film "film.html?lang=vi" out/film.mp4 sound=out/sound.vi.wav
```

Kết quả nằm trong thư mục `out/`. Cả phim mất chừng một phút rưỡi trên laptop có RTX 3050. Nếu bạn dùng Windows mà máy
báo không có `python` thì gõ `py`.

Các lệnh còn lại và cách kiểm tra phim có ghi trong
[render-and-check.md](skills/congrats-you-invented/references/render-and-check.md) (tiếng Anh).

## Những chỗ chưa làm được

- Mình mới chạy thử trên Windows 11 với Chrome và card NVIDIA. macOS và Linux thì chưa thử.
- Phim mẫu có tiếng động nhưng không có giọng đọc, cũng không có nhạc. Giọng thì bạn tự lo: dùng dịch vụ đọc chữ mà bạn
  được phép dùng, hoặc tự thu.
- Hình là 3D đơn giản dựng bằng code, không giống ảnh chụp, còn nhân vật người thì trông như đồ chơi.
- Làm sẵn thì mới có cua, gà mái, gà con, quạ, một nhân vật người và một cái sân nuôi gà. Trừ con cua, mấy thứ kia đều
  lấy từ hai clip ở trên. Muốn con khác, cảnh khác thì agent phải tự dựng, và có khi phải sửa vài vòng mới ưng.
- Agent không nghe được, và cũng có lúc nhìn sót. Trước khi đăng, bạn nhớ bật tiếng xem hết một lượt và soát lại kiến
  thức trong phim.

## Giấy phép và lời cảm ơn

Code theo giấy phép [MIT](LICENSE). Phim bạn làm ra là của bạn. Nhạc, giọng đọc, hình ảnh bạn tự thêm vào thì bạn phải
có quyền dùng.

Bộ này chạy nhờ [three.js](https://threejs.org), [Playwright](https://playwright.dev), ffmpeg và phông chữ Be Vietnam
Pro. Cảm ơn những người làm video "Chúc mừng bạn đã phát minh ra…" và "Congratulations, you just invented…": mình
học cách kể chuyện từ các bạn. Trong repo không có hình, tiếng hay lời thoại nào lấy từ các video đó. Chi tiết xem ở
[NOTICE.md](NOTICE.md).
