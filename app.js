import { GIFEncoder, quantize, applyPalette } from 'https://unpkg.com/gifenc@1.0.3/dist/gifenc.esm.js';

// DOM Elements
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const uploadTriggerBtn = document.getElementById('upload-trigger-btn');
const fileList = document.getElementById('file-list');
const emptyStateMsg = document.getElementById('empty-state-msg');
const themeToggleBtn = document.getElementById('theme-toggle-btn');

let taskCounter = 0;

// Initialize Theme
initializeTheme();

// Initialize Events
uploadTriggerBtn.addEventListener('click', () => fileInput.click());
themeToggleBtn.addEventListener('click', toggleTheme);

// Theme Logic Functions
function initializeTheme() {
    const savedTheme = localStorage.getItem('app-theme');
    const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    
    if (savedTheme === 'light' || (!savedTheme && prefersLight)) {
        document.body.classList.add('light-theme');
    }
}

function toggleTheme() {
    const isLight = document.body.classList.toggle('light-theme');
    localStorage.setItem('app-theme', isLight ? 'light' : 'dark');
}
fileInput.addEventListener('change', handleFileSelect);

// Drag and drop event listeners
dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
});

dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('drag-over');
});

dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    
    if (e.dataTransfer.files.length > 0) {
        processFiles(e.dataTransfer.files);
    }
});

// Event Handler: File Selection
function handleFileSelect(e) {
    if (e.target.files.length > 0) {
        processFiles(e.target.files);
        // Clear input to allow uploading the same file again
        e.target.value = '';
    }
}

// Process selected files
function processFiles(files) {
    // Hide empty state if first time
    if (emptyStateMsg) {
        emptyStateMsg.style.display = 'none';
    }

    Array.from(files).forEach(file => {
        if (!file.type.startsWith('video/')) {
            alert('동영상 파일만 변환이 가능합니다. (예: mp4, webm, avi 등)');
            return;
        }
        createConversionTask(file);
    });
}

// Formatting file size
function formatBytes(bytes, decimals = 2) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

// Helper: seek video to specific time and wait for seeked event
function seekTo(video, time) {
    return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
            video.removeEventListener('seeked', onSeeked);
            reject(new Error('Seek timeout'));
        }, 10000); // 10s safety timeout

        function onSeeked() {
            clearTimeout(timeout);
            video.removeEventListener('seeked', onSeeked);
            resolve();
        }

        video.addEventListener('seeked', onSeeked);
        video.currentTime = time;
    });
}

// Create a task UI and kick off conversion
function createConversionTask(file) {
    taskCounter++;
    const taskId = `task-${taskCounter}`;
    const formattedSize = formatBytes(file.size);
    
    // Create DOM card for task
    const taskCard = document.createElement('div');
    taskCard.className = 'task-card';
    taskCard.id = taskId;
    
    taskCard.innerHTML = `
        <div class="task-card-main">
            <div class="thumbnail-container">
                <canvas class="thumbnail-canvas" id="canvas-thumb-${taskId}"></canvas>
            </div>
            <div class="task-info-panel">
                <div class="file-meta">
                    <span class="file-name" title="${file.name}">${file.name}</span>
                    <span class="file-size">${formattedSize}</span>
                </div>
                
                <div class="progress-container">
                    <div class="progress-track">
                        <div class="progress-fill" id="progress-fill-${taskId}"></div>
                    </div>
                    <div class="progress-details">
                        <span class="progress-status" id="progress-status-${taskId}">파일 로딩 중...</span>
                        <span class="progress-percentage" id="progress-pct-${taskId}">0%</span>
                    </div>
                </div>
            </div>
        </div>
        <div class="download-action">
            <a href="#" download="${file.name.substring(0, file.name.lastIndexOf('.')) || file.name}.gif" 
               class="download-link-btn" id="download-btn-${taskId}">
                <svg class="download-icon-svg" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                다운로드
            </a>
        </div>
    `;
    
    fileList.appendChild(taskCard);

    // Run conversion asynchronously
    runConversion(file, taskId);
}

// Run GIF Conversion Process
async function runConversion(file, taskId) {
    const progressFill = document.getElementById(`progress-fill-${taskId}`);
    const progressStatus = document.getElementById(`progress-status-${taskId}`);
    const progressPct = document.getElementById(`progress-pct-${taskId}`);
    const downloadBtn = document.getElementById(`download-btn-${taskId}`);
    const thumbCanvas = document.getElementById(`canvas-thumb-${taskId}`);
    const thumbCtx = thumbCanvas.getContext('2d');

    // Create temporary video element
    const video = document.createElement('video');
    video.src = URL.createObjectURL(file);
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    try {
        // Wait for video metadata to load
        await new Promise((resolve, reject) => {
            const onMetadata = () => {
                video.removeEventListener('loadedmetadata', onMetadata);
                video.removeEventListener('error', onError);
                resolve();
            };
            const onError = () => {
                video.removeEventListener('loadedmetadata', onMetadata);
                video.removeEventListener('error', onError);
                reject(new Error('비디오 메타데이터 로드 실패'));
            };
            video.addEventListener('loadedmetadata', onMetadata);
            video.addEventListener('error', onError);
        });

        const duration = video.duration;
        const videoWidth = video.videoWidth;
        const videoHeight = video.videoHeight;

        // Validation: Verify if video is loaded correctly
        if (!duration || !videoWidth || !videoHeight) {
            throw new Error('올바르지 않은 비디오 파일 사양');
        }

        progressStatus.textContent = '구간 분석 중...';

        // Downscale layout configuration
        const maxResolutionWidth = 640;
        const scale = Math.min(1, maxResolutionWidth / videoWidth);
        const targetWidth = Math.round(videoWidth * scale);
        const targetHeight = Math.round(videoHeight * scale);

        // Adjust thumbnail canvas size
        thumbCanvas.width = targetWidth;
        thumbCanvas.height = targetHeight;

        // Constants for conversion
        const fps = 29;
        const frameInterval = 1 / fps; // ~0.03448s
        const frameDelay = 1000 / fps; // ~34.48ms

        // Prepare frame sampling timeline (Auto-Montage)
        const times = [];
        let montageMode = false;
        
        if (duration <= 12) {
            // General Mode: capture all frame sequentially
            montageMode = false;
            for (let t = 0; t < duration; t += frameInterval) {
                times.push(t);
            }
            if (times[times.length - 1] < duration) {
                times.push(duration - 0.05); // ensure last bit
            }
        } else {
            // Auto-Montage Mode: 4 segments, each 3 seconds
            montageMode = true;
            const segmentDuration = 3;
            // Define starting points for each segment (10%, 40%, 70%, 90% minus segment length)
            const startPoints = [
                duration * 0.1,
                duration * 0.4,
                duration * 0.7,
                Math.max(0, duration * 0.9 - segmentDuration)
            ];

            startPoints.forEach((start) => {
                const end = Math.min(duration, start + segmentDuration);
                for (let t = start; t < end; t += frameInterval) {
                    times.push(t);
                }
            });
        }

        const totalFrames = times.length;
        if (totalFrames === 0) throw new Error('변환할 프레임이 없습니다.');

        // Initialize Encoder
        const encoder = new GIFEncoder();
        const format = 'rgb565';
        
        // Dynamic Canvas for rendering frames in memory
        const renderCanvas = document.createElement('canvas');
        renderCanvas.width = targetWidth;
        renderCanvas.height = targetHeight;
        const renderCtx = renderCanvas.getContext('2d');

        // Capture Loop
        for (let i = 0; i < totalFrames; i++) {
            const time = times[i];
            
            // UI Status Update by Segment for Montage
            if (montageMode) {
                const framesPerSegment = Math.floor(totalFrames / 4);
                const currentSegment = Math.floor(i / framesPerSegment) + 1;
                const segmentName = ['도입부', '전반부', '후반부', '결말부'][currentSegment - 1] || '하이라이트';
                progressStatus.textContent = `하이라이트 요약: ${segmentName} 캡처 중...`;
            } else {
                progressStatus.textContent = '프레임 추출 중...';
            }

            try {
                // Seek to target timestamp
                await seekTo(video, time);
            } catch (seekError) {
                console.warn(`Seek failed at ${time}s, skipping frame`, seekError);
                continue;
            }

            // Draw to memory canvas
            renderCtx.drawImage(video, 0, 0, targetWidth, targetHeight);

            // Update visible thumbnail with first frame
            if (i === 0) {
                thumbCtx.drawImage(video, 0, 0, targetWidth, targetHeight);
            }

            // Encode frame to GIF
            const imageData = renderCtx.getImageData(0, 0, targetWidth, targetHeight).data;
            const palette = quantize(imageData, 256, { format });
            const index = applyPalette(imageData, palette, { format });
            
            encoder.writeFrame(index, targetWidth, targetHeight, {
                palette,
                delay: frameDelay
            });

            // Update Progress Bar
            const percent = Math.round(((i + 1) / totalFrames) * 100);
            progressFill.style.width = `${percent}%`;
            progressPct.textContent = `${percent}%`;

            // Yield control back to browser to keep UI responsive
            await new Promise(resolve => requestAnimationFrame(resolve));
        }

        // Finalize GIF creation
        progressStatus.textContent = 'GIF 파일 빌드 중...';
        encoder.finish();
        
        const buffer = encoder.bytes();
        const gifBlob = new Blob([buffer], { type: 'image/gif' });
        const gifUrl = URL.createObjectURL(gifBlob);

        // Bind download actions
        downloadBtn.href = gifUrl;
        downloadBtn.classList.add('active');
        
        progressStatus.textContent = '변환 완료!';
        progressFill.style.width = '100%';
        progressPct.textContent = '100%';

    } catch (err) {
        console.error('Error during GIF conversion:', err);
        progressStatus.textContent = '오류 발생';
        progressStatus.style.color = '#ef4444';
        progressPct.textContent = 'Err';
        alert(`변환 작업 중 오류가 발생했습니다: ${err.message}`);
    } finally {
        // Revoke Object URL to free memory after setup
        if (video.src) {
            URL.revokeObjectURL(video.src);
        }
    }
}
