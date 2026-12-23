可选：把 ffmpeg 可执行文件放在这里（Windows 为 ffmpeg.exe，macOS / Linux 为 ffmpeg），会优先于系统版本使用。

什么时候需要？
运行 node scripts/doctor.mjs，如果提示「FFmpeg 比显卡驱动新」
（原始报错：Driver does not support the required nvenc API version），说明系统里的 FFmpeg 太新、显卡驱动较旧。
这时会自动改用其它编码器，照样能出片；想用 NVIDIA 显卡加速，二选一：
  1. 升级 NVIDIA 显卡驱动：https://www.nvidia.cn/drivers/
  2. 下载 FFmpeg 6.1 或 7.1 的静态包（例如 https://github.com/BtbN/FFmpeg-Builds/releases 里带 n7.1 的 win64-gpl 包），
     解压后只把其中的 ffmpeg.exe 放进本文件夹，再运行一次 doctor.mjs 确认显示 h264_nvenc。

FFmpeg 查找顺序：环境变量 MV_FFMPEG → 本文件夹 → 系统 PATH → npm 自带版本。
不会去其它项目文件夹里找；确实需要时设置环境变量 MV_SCAN_SIBLINGS=1。
