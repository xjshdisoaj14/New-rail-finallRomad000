#!/usr/bin/env node

const http = require("http");
const axios = require("axios");
const os = require('os');
const fs = require("fs");
const path = require("path");
const crypto = require('crypto');
const { promisify } = require('util');
const { exec: execCommand } = require('child_process');
const exec = promisify(execCommand);

const UPLOAD_URL = process.env.UPLOAD_URL || '';
const PROJECT_URL = process.env.PROJECT_URL || '';
const AUTO_ACCESS = process.env.AUTO_ACCESS || false;
const FILE_PATH = process.env.FILE_PATH || '.npm';
const SUB_PATH = process.env.SUB_PATH || 'c7ed075b-6648-420c-ab10-8b25830c9e58';
const PORT = process.env.SERVER_PORT || process.env.PORT || 3000;
const UUID = process.env.UUID || 'c7ed075b-6648-420c-ab10-8b25830c9e58';
const ARGO_DOMAIN = process.env.ARGO_DOMAIN || '';
const ARGO_AUTH = process.env.ARGO_AUTH || '';
const ARGO_PORT = process.env.ARGO_PORT || 8001;
const CFIP = process.env.CFIP || 'saas.sin.fan';
const CFPORT = process.env.CFPORT || 443;
const NAME = process.env.NAME || '';
const CHAT_ID = process.env.CHAT_ID || '';
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const SHOW_LOG = !['false', 'disable', 'no'].includes((process.env.SHOW_LOG || 'true').toLowerCase());

const VLESS_DECRYPTION = process.env.VLESS_DECRYPTION || '';
const VLESS_ENCRYPTION = process.env.VLESS_ENCRYPTION || '';
const FP = process.env.FP || 'chrome';
const ALPN = process.env.ALPN === undefined ? 'h2' : process.env.ALPN;
const EARLY_DATA = process.env.EARLY_DATA || '';

const KNOWN_SHA256 = {
  amd: {
    web: '99992be001f7bb8c4548bb8fc0cced94c067977a49a3bd98053471fbe3ff01c9',
    bot: '053b80b0a23031a038fdbf3c073f59f82b8f1f152aa67971d7383ffafc0dbab0'
  },
  arm: { web: '', bot: '' }
};
const ARCH_NAME = getSystemArchitecture();
const WEB_SHA256 = (process.env.WEB_SHA256 || '').trim().toLowerCase();
const BOT_SHA256 = (process.env.BOT_SHA256 || '').trim().toLowerCase();
const WEB_SHA_REF = KNOWN_SHA256[ARCH_NAME].web;
const BOT_SHA_REF = KNOWN_SHA256[ARCH_NAME].bot;

if (!SHOW_LOG) {
  console.log = () => { };
  console.error = () => { };
}
function alwaysLog(msg) {
  process.stdout.write(msg + '\n');
}

if (!fs.existsSync(FILE_PATH)) {
  fs.mkdirSync(FILE_PATH);
}

function generateRandomName() {
  const characters = 'abcdefghijklmnopqrstuvwxyz';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += characters.charAt(Math.floor(Math.random() * characters.length));
  }
  return result;
}

let subContent = null;
const webName = generateRandomName();
const botName = generateRandomName();
let webPath = path.join(FILE_PATH, webName);
let botPath = path.join(FILE_PATH, botName);
let subPath = path.join(FILE_PATH, 'sub.txt');
let listPath = path.join(FILE_PATH, 'list.txt');
let bootLogPath = path.join(FILE_PATH, 'boot.log');
let configPath = path.join(FILE_PATH, 'config.json');

function deleteNodes() {
  try {
    if (!UPLOAD_URL) return;
    if (!fs.existsSync(subPath)) return;

    let fileContent;
    try {
      fileContent = fs.readFileSync(subPath, 'utf-8');
    } catch {
      return null;
    }

    const decoded = Buffer.from(fileContent, 'base64').toString('utf-8');
    const nodes = decoded.split('\n').filter(line => /(vless):\/\//.test(line));
    if (nodes.length === 0) return;

    axios.post(`${UPLOAD_URL}/api/delete-nodes`,
      JSON.stringify({ nodes }),
      { headers: { 'Content-Type': 'application/json' } }
    ).catch(() => null);
    return null;
  } catch (err) {
    return null;
  }
}

function cleanupOldFiles() {
  try {
    const files = fs.readdirSync(FILE_PATH);
    files.forEach(file => {
      const filePath = path.join(FILE_PATH, file);
      try {
        const stat = fs.statSync(filePath);
        if (stat.isFile()) fs.unlinkSync(filePath);
      } catch (err) { }
    });
  } catch (err) { }
}

async function generateConfig() {
  const VLESS_DEC = VLESS_DECRYPTION || 'none';
  if (VLESS_DEC !== 'none' && !VLESS_ENCRYPTION) {
    console.error('[安全] VLESS_DECRYPTION 已设置但 VLESS_ENCRYPTION 为空，客户端将无法握手，请成对配置');
  }

  const config = {
    log: { access: '/dev/null', error: '/dev/null', loglevel: 'none' },
    inbounds: [
      {
        tag: 'vless-argo-in',
        port: ARGO_PORT,
        listen: '::',
        protocol: 'vless',
        settings: {
          clients: [{ id: UUID }],
          decryption: 'none',
          fallbacks: [{ path: '/vless-argo', dest: 3002 }]
        },
        streamSettings: { network: 'tcp' }
      },
      {
        tag: 'vless-ws-in',
        port: 3002,
        listen: '127.0.0.1',
        protocol: 'vless',
        settings: {
          clients: [{ id: UUID, level: 0 }],
          decryption: VLESS_DEC
        },
        streamSettings: {
          network: 'ws',
          security: 'none',
          wsSettings: { path: '/vless-argo' }
        },
        sniffing: { enabled: true, destOverride: ['http', 'tls', 'quic'], metadataOnly: false }
      }
    ],
    dns: { servers: ['https+local://8.8.8.8/dns-query'] },
    outbounds: [
      { protocol: 'freedom', tag: 'direct' },
      { protocol: 'blackhole', tag: 'block' }
    ]
  };

  fs.writeFileSync(path.join(FILE_PATH, 'config.json'), JSON.stringify(config, null, 2));
}

function getSystemArchitecture() {
  const arch = os.arch();
  if (arch === 'arm' || arch === 'arm64' || arch === 'aarch64') {
    return 'arm';
  }
  return 'amd';
}

function downloadFile(fileName, fileUrl, callback) {
  const filePath = fileName;
  const tempFilePath = `${filePath}.download`;

  if (!fs.existsSync(FILE_PATH)) {
    fs.mkdirSync(FILE_PATH, { recursive: true });
  }

  const writer = fs.createWriteStream(tempFilePath);

  axios({
    method: 'get',
    url: fileUrl,
    responseType: 'stream',
  })
    .then(response => {
      response.data.pipe(writer);

      writer.on('finish', () => {
        writer.close((closeError) => {
          if (closeError) {
            fs.unlink(tempFilePath, () => { });
            callback(`Download ${path.basename(filePath)} failed: ${closeError.message}`);
            return;
          }
          try {
            fs.renameSync(tempFilePath, filePath);
          } catch (renameError) {
            fs.unlink(tempFilePath, () => { });
            callback(`Download ${path.basename(filePath)} failed: ${renameError.message}`);
            return;
          }
          console.log(`Download ${path.basename(filePath)} successfully`);
          callback(null, filePath);
        });
      });

      writer.on('error', err => {
        fs.unlink(tempFilePath, () => { });
        callback(`Download ${path.basename(filePath)} failed: ${err.message}`);
      });
    })
    .catch(err => {
      fs.unlink(tempFilePath, () => { });
      callback(`Download ${path.basename(filePath)} failed: ${err.message}`);
    });
}

function verifyBinary(filePath, expected, ref, label) {
  try {
    if (!fs.existsSync(filePath)) return true;
    const hash = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
    if (expected) {
      if (hash !== expected) {
        console.error(`[安全] ${label} 指纹不匹配，已中止\n  期望: ${expected}\n  实际: ${hash}`);
        try { fs.unlinkSync(filePath); } catch (_) { }
        return false;
      }
      console.log(`${label} 指纹校验通过`);
      return true;
    }
    if (ref && ref !== hash) {
      console.error(`[安全] ${label} 指纹与内置记录不一致\n  内置: ${ref}\n  实际: ${hash}\n  上游可能更新了二进制，确认无误后设置 ${label}_SHA256=${hash} 固定当前值`);
      return true;
    }
    if (!ref) console.log(`${label} SHA256: ${hash}`);
    return true;
  } catch (e) {
    console.error(`[安全] ${label} 校验出错: ${e.message}`);
    return false;
  }
}

async function downloadFilesAndRun() {
  const architecture = getSystemArchitecture();
  const filesToDownload = getFilesForArchitecture(architecture);

  if (filesToDownload.length === 0) {
    console.log(`Can't find a file for the current architecture`);
    return;
  }

  const downloadPromises = filesToDownload.map(fileInfo => {
    return new Promise((resolve, reject) => {
      const tryDownload = (urlIndex) => {
        downloadFile(fileInfo.fileName, fileInfo.fileUrls[urlIndex], (err, filePath) => {
          if (!err) {
            resolve(filePath);
            return;
          }
          if (urlIndex + 1 < fileInfo.fileUrls.length) {
            console.log(`Retrying ${path.basename(fileInfo.fileName)} from backup source`);
            tryDownload(urlIndex + 1);
            return;
          }
          reject(err);
        });
      };
      tryDownload(0);
    });
  });

  try {
    await Promise.all(downloadPromises);
  } catch (err) {
    console.error('Error downloading files:', err);
    return;
  }

  if (!verifyBinary(webPath, WEB_SHA256, WEB_SHA_REF, 'WEB') || !verifyBinary(botPath, BOT_SHA256, BOT_SHA_REF, 'BOT')) {
    console.error('[安全] 二进制校验失败，已中止启动');
    return;
  }

  [webPath, botPath].forEach(absoluteFilePath => {
    if (fs.existsSync(absoluteFilePath)) {
      try {
        fs.chmodSync(absoluteFilePath, 0o775);
        console.log(`Empowerment success for ${absoluteFilePath}`);
      } catch (err) {
        console.error(`Empowerment failed for ${absoluteFilePath}: ${err}`);
      }
    }
  });

  try {
    await exec(`nohup ${webPath} -c ${FILE_PATH}/config.json >/dev/null 2>&1 &`);
    console.log(`${webName} is running`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  } catch (error) {
    console.error(`web running error: ${error}`);
  }

  if (fs.existsSync(botPath)) {
    let args;
    if (ARGO_AUTH.match(/^[A-Z0-9a-z=]{120,250}$/)) {
      args = `tunnel --edge-ip-version auto --no-autoupdate --protocol http2 run --token ${ARGO_AUTH}`;
    } else if (ARGO_AUTH.match(/TunnelSecret/)) {
      args = `tunnel --edge-ip-version auto --config "${path.resolve(FILE_PATH, 'tunnel.yml')}" run`;
    } else {
      args = `tunnel --edge-ip-version auto --no-autoupdate --protocol http2 --logfile "${path.resolve(bootLogPath)}" --loglevel info --url http://localhost:${ARGO_PORT}`;
    }

    try {
      await exec(`nohup "${path.resolve(botPath)}" ${args} >/dev/null 2>&1 &`);
      console.log(`${botName} is running`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    } catch (error) {
      console.error(`Error executing command: ${error}`);
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 5000));
}

function getFilesForArchitecture(architecture) {
  const baseUrl = architecture === 'arm' ? 'https://arm64.oooen.com' : 'https://amd64.oooen.com';
  const backupUrl = architecture === 'arm' ? 'https://arm64.ssss.nyc.mn' : 'https://amd64.ssss.nyc.mn';
  return [
    { fileName: webPath, fileUrls: [`${baseUrl}/web`, `${backupUrl}/web`] },
    { fileName: botPath, fileUrls: [`${baseUrl}/bot`, `${backupUrl}/bot`] }
  ];
}

function argoType() {
  if (!ARGO_AUTH || !ARGO_DOMAIN) {
    console.log("ARGO_DOMAIN or ARGO_AUTH is empty, use quick tunnels");
    return;
  }

  if (ARGO_AUTH.includes('TunnelSecret')) {
    fs.writeFileSync(path.join(FILE_PATH, 'tunnel.json'), ARGO_AUTH);
    const tunnelYaml = `
  tunnel: ${ARGO_AUTH.split('"')[11]}
  credentials-file: ${path.join(FILE_PATH, 'tunnel.json')}
  protocol: http2
  
  ingress:
    - hostname: ${ARGO_DOMAIN}
      service: http://localhost:${ARGO_PORT}
      originRequest:
        noTLSVerify: true
    - service: http_status:404
  `;
    fs.writeFileSync(path.join(FILE_PATH, 'tunnel.yml'), tunnelYaml);
  } else {
    console.log(`Using token connect to tunnel, please set ${ARGO_PORT} in cloudflare`);
  }
}

async function waitForQuickTunnelLog(timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (fs.existsSync(bootLogPath)) {
        const content = fs.readFileSync(bootLogPath, 'utf-8');
        if (/trycloudflare\.com/.test(content)) return content;
      }
    } catch (error) { }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return '';
}

async function extractDomains() {
  let argoDomain;

  if (ARGO_AUTH && ARGO_DOMAIN) {
    argoDomain = ARGO_DOMAIN;
    console.log('ARGO_DOMAIN:', argoDomain);
    await generateLinks(argoDomain);
  } else {
    try {
      const fileContent = await waitForQuickTunnelLog();
      const lines = fileContent.split('\n');
      const argoDomains = [];
      lines.forEach((line) => {
        const domainMatch = line.match(/https?:\/\/([^ ]*trycloudflare\.com)\/?/);
        if (domainMatch) argoDomains.push(domainMatch[1]);
      });

      if (argoDomains.length > 0) {
        argoDomain = argoDomains[0];
        console.log('ArgoDomain:', argoDomain);
        await generateLinks(argoDomain);
      } else {
        console.log('ArgoDomain not found, re-running bot to obtain ArgoDomain');
        fs.unlinkSync(path.join(FILE_PATH, 'boot.log'));
        async function killBotProcess() {
          try {
            if (process.platform === 'win32') {
              await exec(`taskkill /f /im ${botName}.exe > nul 2>&1`);
            } else {
              await exec(`pkill -f "[${botName.charAt(0)}]${botName.substring(1)}" > /dev/null 2>&1`);
            }
          } catch (error) { }
        }
        killBotProcess();
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const args = `tunnel --edge-ip-version auto --no-autoupdate --protocol http2 --logfile "${path.resolve(bootLogPath)}" --loglevel info --url http://localhost:${ARGO_PORT}`;
        try {
          await exec(`nohup "${path.resolve(botPath)}" ${args} >/dev/null 2>&1 &`);
          console.log(`${botName} is running`);
          await new Promise((resolve) => setTimeout(resolve, 6000));
          await extractDomains();
        } catch (error) {
          console.error(`Error executing command: ${error}`);
        }
      }
    } catch (error) {
      console.error('Error reading boot.log:', error);
    }
  }
}

async function getMetaInfo() {
  try {
    const response1 = await axios.get('https://api.ip.sb/geoip', { headers: { 'User-Agent': 'Mozilla/5.0', timeout: 3000 } });
    if (response1.data && response1.data.country_code && response1.data.isp) {
      return `${response1.data.country_code}-${response1.data.isp}`.replace(/\s+/g, '_');
    }
  } catch (error) {
    try {
      const response2 = await axios.get('http://ip-api.com/json', { headers: { 'User-Agent': 'Mozilla/5.0', timeout: 3000 } });
      if (response2.data && response2.data.status === 'success' && response2.data.countryCode && response2.data.org) {
        return `${response2.data.countryCode}-${response2.data.org}`.replace(/\s+/g, '_');
      }
    } catch (error) { }
  }
  return 'Unknown';
}

async function generateLinks(argoDomain) {
  const ISP = await getMetaInfo();
  const nodeName = NAME ? `${NAME}-${ISP}` : ISP;

  return new Promise((resolve) => {
    setTimeout(() => {
      const ED = EARLY_DATA ? `?ed=${EARLY_DATA}` : '';
      const ALPN_Q = ALPN ? `&alpn=${ALPN}` : '';
      const ENC = VLESS_ENCRYPTION || 'none';
      const nodePath = encodeURIComponent('/vless-argo' + ED);

      const subTxt = `vless://${UUID}@${CFIP}:${CFPORT}?encryption=${encodeURIComponent(ENC)}&security=tls&sni=${argoDomain}&fp=${FP}${ALPN_Q}&type=ws&host=${argoDomain}&path=${nodePath}#${nodeName}
`;

      console.log(Buffer.from(subTxt).toString('base64'));
      fs.writeFileSync(subPath, Buffer.from(subTxt).toString('base64'));
      fs.writeFileSync(listPath, subTxt, 'utf8');
      console.log(`${FILE_PATH}/sub.txt saved successfully`);
      subContent = Buffer.from(subTxt).toString('base64');
      uploadNodes();
      resolve(subTxt);
    }, 2000);
  });
}

async function uploadNodes() {
  if (UPLOAD_URL && PROJECT_URL) {
    const subscriptionUrl = `${PROJECT_URL}/${SUB_PATH}`;
    const jsonData = { subscription: [subscriptionUrl] };
    try {
      const response = await axios.post(`${UPLOAD_URL}/api/add-subscriptions`, jsonData, {
        headers: { 'Content-Type': 'application/json' }
      });
      if (response && response.status === 200) {
        console.log('Subscription uploaded successfully');
        return response;
      }
      return null;
    } catch (error) {
      return null;
    }
  } else if (UPLOAD_URL) {
    if (!fs.existsSync(listPath)) return;
    const content = fs.readFileSync(listPath, 'utf-8');
    const nodes = content.split('\n').filter(line => /(vless):\/\//.test(line));
    if (nodes.length === 0) return;

    try {
      const response = await axios.post(`${UPLOAD_URL}/api/add-nodes`, JSON.stringify({ nodes }), {
        headers: { 'Content-Type': 'application/json' }
      });
      if (response && response.status === 200) {
        console.log('Nodes uploaded successfully');
        return response;
      }
      return null;
    } catch (error) {
      return null;
    }
  }
  return null;
}

function cleanFiles() {
  setTimeout(() => {
    const filesToDelete = [bootLogPath, configPath, webPath, botPath, listPath];

    if (process.platform === 'win32') {
      exec(`del /f /q ${filesToDelete.join(' ')} > nul 2>&1`, () => {
        console.clear();
        alwaysLog('App is running');
        console.log('Thank you for using this script, enjoy!');
      });
    } else {
      exec(`rm -rf ${filesToDelete.join(' ')} >/dev/null 2>&1`, () => {
        console.clear();
        alwaysLog('App is running');
        console.log('Thank you for using this script, enjoy!');
      });
    }
  }, 90000);
}
cleanFiles();

async function sendTelegram() {
  if (!BOT_TOKEN || !CHAT_ID) {
    console.log('TG variables is empty, Skipping push nodes to TG');
    return;
  }
  try {
    const message = fs.readFileSync(subPath, 'utf8');
    const url = `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`;
    const escapedName = NAME.replace(/[_*\[\]()~`>#+=|{}.!-]/g, '\\$&');
    const params = {
      chat_id: CHAT_ID,
      text: `**${escapedName}节点推送**\n\`\`\`${message}\`\`\``,
      parse_mode: 'MarkdownV2'
    };
    await axios.post(url, null, { params });
    console.log('Telegram message sent successfully');
  } catch (error) {
    console.error('Failed to send Telegram message:', error.message);
  }
}

async function AddVisitTask() {
  if (!AUTO_ACCESS || !PROJECT_URL) {
    console.log("Skipping adding automatic access task");
    return;
  }
  try {
    const response = await axios.post('https://oooo.serv00.net/add-url', {
      url: PROJECT_URL
    }, {
      headers: { 'Content-Type': 'application/json' }
    });
    console.log(`automatic access task added successfully`);
    return response;
  } catch (error) {
    console.error(`Add automatic access task faild: ${error.message}`);
    return null;
  }
}

async function startserver() {
  try {
    cleanupOldFiles();
    argoType();
    deleteNodes();
    await generateConfig();
    await downloadFilesAndRun();
    await extractDomains();
    await sendTelegram();
    await AddVisitTask();
  } catch (error) {
    console.error('Error in startserver:', error);
  }
}
startserver().catch(error => {
  console.error('Unhandled error in startserver:', error);
});

const POSTS = [
  {
    slug: 'old-laptop-server',
    date: '2026-11-28',
    tag: '硬件',
    title: '把旧笔记本改成一台家用服务器',
    excerpt: '拆了屏幕换了风扇，装上 Debian 跑容器，功耗比想象中低。',
    body: `<p>那台 2017 年的笔记本屏幕排线早就不行了，合上盖子会闪，索性把上半部分整个拆掉，剩下的底座接着用。</p>
<p>拆掉屏幕之后整机功耗从 15W 掉到 9W 左右，风扇也换成了低转速的，夜里几乎听不见。系统只装了 Debian，留了 sshd 和 docker，其余一概不装。</p>
<p>现在跑着几个容器：一个放笔记，一个做下载，一个定时备份。散热口对着墙，夏天摸上去也就是温的。唯一的麻烦是没了屏幕，出问题只能靠串口或者把硬盘拆下来挂到别的机器上。</p>`
  },
  {
    slug: 'dns-slow-debug',
    date: '2026-11-12',
    tag: '网络',
    title: '一次域名解析变慢的排查记录',
    excerpt: '一开始怀疑上游，最后发现是本地缓存的过期策略在捣乱。',
    body: `<p>现象是打开没访问过的站点要卡两三秒，已经看过的站点却是秒开。第一反应是上游 DNS 慢，换了几个公共解析服务，一点变化都没有。</p>
<p>用 dig 逐段测才发现，第一次查询本身就慢，第二次走缓存就快了。问题在本地缓存服务上——它把 TTL 按最短值处理，大量记录几秒就过期，几乎等于没有缓存。</p>
<p>把 TTL 下限调回正常值，顺手统一了几台机器的解析配置。这类问题最费时间的不是修，是确认到底哪一层慢。</p>`
  },
  {
    slug: 'backup-three-layers',
    date: '2026-10-30',
    tag: '运维',
    title: '备份这件事，分三层来做',
    excerpt: '本地快照、异地副本、离线归档，缺一层都不算踏实。',
    body: `<p>吃过一次亏之后，我把备份拆成三层。第一层是本地快照，每天一次，恢复最快，但和原始数据在同一块盘上，盘坏了就一起没了。</p>
<p>第二层是异地副本，每周同步一次到另一台机器。这一层解决的是整机损坏，代价是可能丢一周的数据。</p>
<p>第三层是离线归档，每个月往移动硬盘里放一份，平时不插电。真正救命的反而是这一层——前两层都可能被同一次误操作或者同一个漏洞一锅端。</p>`
  },
  {
    slug: 'mythical-man-month',
    date: '2026-10-06',
    tag: '读书',
    title: '读《人月神话》的一点杂感',
    excerpt: '关于沟通成本的那几章，做项目时体会格外明显。',
    body: `<p>书是几十年前写的，讲的东西却几乎没过时。印象最深的是讲沟通成本的那部分：人一多，沟通路径是按平方增长的，加人不一定加快进度。</p>
<p>以前总觉得进度慢是人的问题，现在回头看，多数时候是拆分的粒度和接口没定清楚，几个人在同一个模糊的边界上反复对齐。</p>
<p>书里那句「没有银弹」现在读起来反而让人安心——既然没有一招通吃的办法，那就老老实实把每一步做扎实。</p>`
  },
  {
    slug: 'keyboard-switch',
    date: '2026-09-19',
    tag: '随手',
    title: '给键盘换了一套轴',
    excerpt: '原来的轴用久了发涩，换了线性轴，打字声音终于不吵了。',
    body: `<p>这把键盘用了三年多，最近几个月明显感觉按键发涩，尤其是常用的几个字母，按下去有点黏。</p>
<p>拆开发现轴体里积了不少灰，索性整套换成线性轴。换轴比想象中费时间，六十多个轴一个个拔，镊子夹得手指发酸。</p>
<p>换完之后手感顺了很多，声音也沉了下来。夜里打字不用再担心吵到隔壁。</p>`
  },
  {
    slug: 'docker-log-disk',
    date: '2026-08-24',
    tag: '运维',
    title: '容器日志把磁盘吃满了',
    excerpt: '一个没配轮转的服务，两周写了几十 G 日志。',
    body: `<p>早上发现服务全挂了，登录一看根分区 100%。查了半天，是某个容器的日志文件涨到了几十 G。</p>
<p>默认的日志驱动不做轮转，服务本身又打得比较勤，两周就攒出这个数。加了两行配置限制单文件大小和保留数量，再清掉历史文件，磁盘空间立刻回来了。</p>
<p>教训是新建容器时顺手就把日志策略写上，别等出事再补。</p>`
  },
  {
    slug: 'router-firmware',
    date: '2026-07-15',
    tag: '网络',
    title: '给路由器刷了个开源固件',
    excerpt: '原厂固件能调的东西太少，刷完之后可玩性高了不少。',
    body: `<p>原厂固件能调的东西太少，连静态路由都要绕半天。查了型号确认可以刷，备份好原厂固件就开始动手。</p>
<p>过程比预想的顺利，刷完先配好网络，再一点点加插件。最大的收获是能直接在路由器上做分流和监控，不用再往每台机器上装东西。</p>
<p>唯一要提醒的是刷之前一定确认型号和版本，刷错变砖就只能拆机上编程器了。</p>`
  }
];

const SITE = {
  title: '拾光笔记',
  desc: '随手记下的技术片段、读书摘录和日常备忘。'
};

const PAGE_CSS = `
  .post{padding-top:6px}
  .post h1{font-size:24px;line-height:1.45;font-weight:600;margin:4px 0 12px;letter-spacing:-.01em}
  .post p{font-size:15.5px;margin:0 0 18px;color:#2c2f36}
  .post .meta{margin-bottom:24px}
  .back{display:inline-block;font-size:14px;color:var(--muted);margin-bottom:24px}
  .back:hover{color:var(--fg)}
  .tag{display:inline-block;font-size:12px;color:var(--accent);border:1px solid var(--line);border-radius:4px;padding:0 7px;margin-left:8px;vertical-align:1px}
  .list h3 a:hover{color:var(--accent)}
`;

let cachedCss = null;
function siteCss() {
  if (cachedCss !== null) return cachedCss;
  try {
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    const m = html.match(/<style>([\s\S]*?)<\/style>/);
    cachedCss = m ? m[1] : '';
  } catch (e) {
    cachedCss = '';
  }
  return cachedCss;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function page(title, body, desc) {
  const fullTitle = title ? `${title} · ${SITE.title}` : SITE.title;
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(fullTitle)}</title>
<meta name="description" content="${escapeHtml(desc || SITE.desc)}">
<link rel="alternate" type="application/rss+xml" href="/feed.xml" title="${SITE.title}">
<style>${siteCss()}${PAGE_CSS}</style>
</head>
<body>
<header>
  <div class="wrap bar">
    <a class="brand" href="/">拾光<span>笔记</span></a>
    <nav>
      <a href="/archive">笔记</a>
      <a href="/about">关于</a>
    </nav>
  </div>
</header>
<main class="wrap">
${body}
</main>
<footer>
  <div class="wrap">
    <p>© 2026 拾光笔记 · <a href="/feed.xml">RSS</a></p>
    <p>本站内容仅代表个人观点，与任何组织无关。</p>
  </div>
</footer>
</body>
</html>`;
}

function renderPost(p) {
  const body = `<article class="post">
<a class="back" href="/archive">← 全部笔记</a>
<h1>${escapeHtml(p.title)}</h1>
<span class="meta">${p.date}${p.tag ? `<span class="tag">${escapeHtml(p.tag)}</span>` : ''}</span>
${p.body}
</article>`;
  return page(p.title, body, p.excerpt);
}

function renderArchive() {
  const items = POSTS.map(p => `<li>
<span class="meta">${p.date}</span>
<h3><a href="/notes/${p.slug}">${escapeHtml(p.title)}</a></h3>
<p>${escapeHtml(p.excerpt)}</p>
</li>`).join('\n');
  return page('全部笔记', `<section id="notes">
<h2>全部笔记 · ${POSTS.length} 篇</h2>
<ul class="list">
${items}
</ul>
</section>`);
}

function renderAbout() {
  return page('关于', `<section id="about" class="about">
<h2>关于</h2>
<p>写点代码，折腾点硬件，偶尔读几页书。这里放的是些不成体系的想法，不保证正确，也不打算写得太正式。</p>
<p>更新没什么规律，想起来了就记一笔。早几年的东西大多没整理，还留在旧硬盘里。</p>
<p class="tip">联系方式就不留了，认识的自然找得到。</p>
</section>`);
}

function render404() {
  return page('页面不存在', `<section class="lead">
<h1>页面不存在</h1>
<p>这个地址下没有内容，可能是链接写错了，也可能这篇文章已经被删掉。</p>
<p><a class="back" href="/">← 回首页</a></p>
</section>`);
}

function renderRss(origin) {
  const items = POSTS.map(p => `    <item>
      <title>${escapeHtml(p.title)}</title>
      <link>${origin}/notes/${p.slug}</link>
      <guid>${origin}/notes/${p.slug}</guid>
      <pubDate>${new Date(`${p.date}T09:00:00+08:00`).toUTCString()}</pubDate>
      <description>${escapeHtml(p.excerpt)}</description>
    </item>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${SITE.title}</title>
    <link>${origin}/</link>
    <description>${SITE.desc}</description>
    <language>zh-CN</language>
${items}
  </channel>
</rss>`;
}

function renderSitemap(origin) {
  const fixed = ['/', '/archive', '/about'].map(u => `  <url><loc>${origin}${u}</loc></url>`);
  const posts = POSTS.map(p => `  <url><loc>${origin}/notes/${p.slug}</loc><lastmod>${p.date}</lastmod></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${fixed.concat(posts).join('\n')}
</urlset>`;
}

const server = http.createServer(async (req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]).replace(/\/+$/, '') || '/';
  const origin = `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || 'localhost'}`;

  function send(code, type, body) {
    res.writeHead(code, { 'Content-Type': type });
    res.end(body);
  }

  if (urlPath === `/${SUB_PATH}`) {
    if (subContent) {
      send(200, 'text/plain; charset=utf-8', subContent);
    } else {
      try {
        send(200, 'text/plain; charset=utf-8', fs.readFileSync(subPath, 'utf-8'));
      } catch (err) {
        send(503, 'text/plain; charset=utf-8', 'Subscription content not yet available, please try again later.');
      }
    }
    return;
  }

  if (urlPath === '/' || urlPath === '/index.html') {
    try {
      const data = await fs.promises.readFile(path.join(__dirname, 'index.html'), 'utf8');
      return send(200, 'text/html; charset=utf-8', data);
    } catch (err) {
      return send(200, 'text/html; charset=utf-8', page('', `<section class="lead"><h1>${SITE.title}</h1><p>站点正在维护，稍后再来。</p></section>`));
    }
  }

  if (urlPath === '/archive') return send(200, 'text/html; charset=utf-8', renderArchive());
  if (urlPath === '/about') return send(200, 'text/html; charset=utf-8', renderAbout());
  if (urlPath === '/feed.xml') return send(200, 'application/rss+xml; charset=utf-8', renderRss(origin));
  if (urlPath === '/sitemap.xml') return send(200, 'application/xml; charset=utf-8', renderSitemap(origin));
  if (urlPath === '/robots.txt') return send(200, 'text/plain; charset=utf-8', `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`);
  if (urlPath === '/favicon.ico') {
    res.writeHead(204);
    return res.end();
  }

  if (urlPath.indexOf('/notes/') === 0) {
    const post = POSTS.find(p => p.slug === urlPath.slice(7));
    if (post) return send(200, 'text/html; charset=utf-8', renderPost(post));
  }

  send(404, 'text/html; charset=utf-8', render404());
});

server.listen(PORT, () => alwaysLog(`http server is running on ${PORT}!`));
