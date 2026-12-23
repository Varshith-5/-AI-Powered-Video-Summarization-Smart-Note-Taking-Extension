// Plain-English glossary for technical terms, Big-O notation, and common CLI commands.
// Used by the offline simple-English explainer so notes teach concepts clearly instead of repeating jargon.

export const SIMPLE_GLOSSARY = {
  acid: 'Four safety rules for databases (Atomicity, Consistency, Isolation, Durability) so data stays accurate even if a crash happens.',
  algorithm: 'A clear, step-by-step recipe a computer follows to solve a problem.',
  api: 'A bridge (Application Programming Interface) that lets two different software apps talk to each other safely.',
  architecture: 'The high-level blueprint showing how all parts of a software system connect and work together.',
  array: 'A numbered list of items stored side by side in memory, like lockers in a row.',
  async: 'A way of running code so the app can start a slow task (like downloading data) without freezing while waiting.',
  asynchronous: 'A way of running code so the app can start a slow task (like downloading data) without freezing while waiting.',
  authentication: 'Checking who you are (for example, logging in with a password or Google sign-in).',
  authorization: 'Checking what you are allowed to do after logging in (for example, viewer vs. admin permissions).',
  backend: 'The behind-the-scenes server side of an app that handles logic, security, and database data.',
  bfs: 'Breadth-First Search — exploring a graph or tree level by level, like ripples spreading in water.',
  binary: 'Number system using only 0 and 1, which computers use to represent everything.',
  browser: 'The app (like Chrome or Edge) that downloads web pages and runs HTML, CSS, and JavaScript.',
  buffer: 'A temporary holding area in memory that stores data briefly while it moves from one place to another.',
  cache: 'Fast temporary storage that keeps copies of frequently used data so the app does not have to fetch it slowly again.',
  caching: 'Saving frequently needed answers in fast memory (like RAM) so future requests finish much faster.',
  callback: 'A function you hand to another function so it can call you back later when a task finishes.',
  cdn: 'Content Delivery Network — servers spread around the world that deliver files from the location closest to you.',
  'ci/cd': 'Automatically testing and releasing code changes every time developers push updates.',
  class: 'A reusable blueprint in code used to create objects with shared properties and actions.',
  cli: 'Command-Line Interface — controlling a computer or tool by typing text commands instead of clicking buttons.',
  client: 'The user-facing side (like a web browser or phone app) that asks a server for information.',
  cloud: 'Renting powerful computers and storage over the internet instead of buying physical servers yourself.',
  cluster: 'A group of computers working together as one team to share workload and stay online if one fails.',
  compiler: 'A tool that translates human-readable code into fast machine instructions before the program runs.',
  complexity: 'How much extra time or memory a program needs as the input grows bigger.',
  component: 'A reusable building block of a user interface (like a button, navbar, or video card).',
  concurrency: 'Managing multiple tasks at the same time so none of them block each other unnecessarily.',
  container: 'A lightweight, sealed box holding an app plus everything it needs so it runs the same on any computer.',
  cors: 'A browser security rule that controls whether a website on one domain can request data from another domain.',
  cpu: 'The computer’s main brain that executes program instructions and math operations.',
  csrf: 'A web attack that tricks a logged-in user’s browser into sending an unwanted action to a trusted site.',
  css: 'The styling language that controls colors, fonts, spacing, and layout on web pages.',
  database: 'An organized digital filing system designed to store, search, and update large amounts of data reliably.',
  debugging: 'Finding and fixing mistakes (bugs) in code step by step.',
  dependency: 'An outside library or package that your project needs in order to work.',
  deploy: 'Publishing an app onto a live server so real users can access it.',
  deployment: 'Publishing an app onto a live server so real users can access it.',
  dfs: 'Depth-First Search — exploring one path in a graph or tree all the way to the end before backtracking.',
  dns: 'The internet’s phonebook — translates easy website names (like youtube.com) into numeric IP addresses.',
  docker: 'A popular tool that packages apps into containers so they behave identically on laptops and servers.',
  dom: 'The tree-like map a browser builds from HTML so JavaScript can read and update elements on the page.',
  encryption: 'Scrambling readable data into secret code so only people with the right key can read it.',
  endpoint: 'A specific web address (URL) on a server where an app can send a request to get or change data.',
  firewall: 'A digital security guard that checks network traffic and blocks unauthorized connections.',
  framework: 'A structured toolkit of ready-made code patterns that helps developers build apps faster.',
  frontend: 'The visible part of an app or website that users see and click on.',
  function: 'A named, reusable chunk of code that takes inputs, does a job, and optionally returns a result.',
  git: 'A version-control system that tracks every change to your code and lets teams collaborate safely.',
  github: 'A cloud platform for storing Git projects, reviewing code, and working with teammates.',
  gpu: 'A specialized processor built to run thousands of simple math calculations at once (great for graphics and AI).',
  graphql: 'A flexible API query style where the client asks for the exact fields it needs in one request.',
  grpc: 'A very fast system for microservices to talk directly using compact binary messages.',
  hash: 'A fixed-size scrambled fingerprint computed from input data — useful for fast lookups and password safety.',
  hashmap: 'A data structure that stores key-value pairs so you can find items almost instantly by their key.',
  heap: 'A tree-shaped structure that always keeps the smallest or largest item easy to grab at the top.',
  hook: 'A special React function (like useState or useEffect) that lets components remember data and respond to changes.',
  html: 'The skeleton language of web pages that defines headings, text, links, images, and buttons.',
  http: 'The standard rulebook web browsers and servers use to request and send pages and data.',
  https: 'Encrypted, secure HTTP that protects data while it travels between your browser and a website.',
  idempotent: 'Safe to repeat — running the same operation multiple times gives the same result as running it once.',
  index: 'A shortcut lookup table in a database (like a book’s back index) that makes searches dramatically faster.',
  indexing: 'Building shortcut lookup tables in a database so queries avoid scanning every single row.',
  inference: 'Running a trained AI model on new input to produce a prediction or answer.',
  inheritance: 'In OOP, letting a new class reuse properties and behaviors from an existing parent class.',
  interface: 'A contract describing which methods or fields an object must provide.',
  javascript: 'The programming language that makes web pages interactive inside browsers (and runs servers via Node.js).',
  json: 'A lightweight, human-readable text format (using keys and values) for sharing data between apps.',
  jwt: 'JSON Web Token — a signed digital pass an app sends on requests to prove a user already logged in.',
  k8s: 'Short for Kubernetes — an automated manager that runs, scales, and heals containers across servers.',
  kafka: 'A high-speed messaging pipeline that streams millions of events between services in real time.',
  kernel: 'The core heart of an operating system that talks directly to hardware (CPU, memory, disk).',
  kubernetes: 'A system that automatically runs, scales, and restarts containerized apps across many servers.',
  latency: 'How long you have to wait from sending a request until the first answer arrives (lower is faster).',
  lfu: 'Least Frequently Used — a cache cleanup rule that deletes items used the fewest times overall.',
  library: 'A collection of reusable code someone else wrote that you can plug into your own project.',
  linux: 'A widely used open-source operating system that powers most web servers, containers, and cloud machines.',
  'load balancer': 'A traffic cop placed in front of multiple servers that spreads incoming users evenly so none get overloaded.',
  loop: 'A code instruction that repeats the same steps until a condition stops being true.',
  lru: 'Least Recently Used — a cache cleanup rule that removes whichever item has not been used for the longest time.',
  memory: 'Temporary working space (RAM) where a running program keeps data it needs right away.',
  microservice: 'A small, focused independent service that handles one specific job inside a larger app.',
  microservices: 'Splitting one huge app into many small, independent services that can be updated and scaled separately.',
  middleware: 'Code that sits in the middle of a request pipeline to handle tasks like logging, security, or error checks.',
  migration: 'A tracked, safe update step that changes a database’s table structure over time.',
  model: 'In AI/ML, a mathematical system trained on examples to recognize patterns or generate answers.',
  mongodb: 'A popular NoSQL database that stores flexible JSON-like documents instead of strict spreadsheet tables.',
  mutex: 'A digital lock ensuring only one thread accesses a shared resource at a time to avoid data corruption.',
  network: 'Connected computers sharing data over cables or Wi-Fi.',
  'neural network': 'An AI model inspired loosely by connected brain layers that learns patterns from lots of examples.',
  nodejs: 'A runtime that lets developers run JavaScript outside the browser to build backend servers and tools.',
  nosql: 'A family of non-table databases (document, key-value, graph) built for flexible shapes or huge scale.',
  oauth: 'A secure permission standard letting you sign in or grant limited access (e.g., "Sign in with Google") without sharing your password.',
  oop: 'Object-Oriented Programming — organizing code around objects that bundle data and behavior together.',
  orm: 'A helper library that lets you talk to a database using normal programming objects instead of raw SQL strings.',
  packet: 'A small chunk of data sent across a network and reassembled at its destination.',
  pipeline: 'A chain of automatic steps where the output of one step becomes the input of the next.',
  pointer: 'A variable that stores the memory address (location) of another piece of data.',
  polymorphism: 'Letting different object types respond to the same method name in their own specific way.',
  postgres: 'A powerful, reliable open-source SQL relational database used heavily in production systems.',
  postgresql: 'A powerful, reliable open-source SQL relational database used heavily in production systems.',
  process: 'A running program with its own private protected memory space.',
  promise: 'A placeholder object in JavaScript representing a future result (success or failure) from an async task.',
  protocol: 'An agreed-upon set of communication rules that computers follow when exchanging data.',
  proxy: 'A middleman server that forwards requests on behalf of users or backend servers.',
  python: 'A beginner-friendly, widely used programming language popular for automation, web apps, data, and AI.',
  query: 'A question or command sent to a database to fetch, insert, update, or delete data.',
  queue: 'A waiting line data structure where the first item in is the first item out (FIFO).',
  rbac: 'Role-Based Access Control — giving users permissions based on their job role (student, teacher, admin).',
  react: 'A popular JavaScript library for building interactive user interfaces out of reusable components.',
  recursion: 'A technique where a function solves a big problem by calling itself on smaller pieces until it hits a base case.',
  redis: 'An ultra-fast in-memory key-value database commonly used for caching, sessions, and real-time counters.',
  refactor: 'Cleaning up and reorganizing existing code so it is easier to read and maintain without changing what it does.',
  regex: 'A compact search pattern used to match, extract, or validate text (like emails or dates).',
  rest: 'A simple, widely used API style built around standard URLs and HTTP verbs (GET, POST, PUT, DELETE).',
  routing: 'Directing incoming web URLs or network traffic to the right page or code handler.',
  scalability: 'How well a system handles growth — staying fast and reliable when users or data multiply.',
  scaling: 'Adding more resources (bigger machine or more machines) so an app can serve more users smoothly.',
  schema: 'The blueprint of a database defining table names, column types, and relationships.',
  sdk: 'Software Development Kit — a ready-made bundle of tools and helper libraries for building with a platform.',
  semaphore: 'A counter lock that limits how many threads can use a shared resource at the same time.',
  serialization: 'Converting an in-memory object into a transferable format (like JSON or bytes) to send or save it.',
  server: 'A computer or program that listens for requests and sends back data, web pages, or actions.',
  serverless: 'Running backend code in the cloud without managing servers yourself — you only pay when it runs.',
  session: 'Temporary remembered state that keeps track of a logged-in user across multiple requests.',
  sharding: 'Splitting a massive database across several smaller machines so each server stores only a slice of the data.',
  sql: 'Structured Query Language — the standard language for working with relational table databases.',
  sqlite: 'A tiny, self-contained SQL database stored inside a single file on disk.',
  ssh: 'Secure Shell — an encrypted way to log into and control a remote server through the terminal.',
  ssl: 'Older name for TLS — encryption that secures website traffic (the padlock in the browser bar).',
  stack: 'A pile data structure where the last item added is the first one removed (LIFO, like browser Back history).',
  state: 'Data inside an app that can change over time and updates what appears on the screen.',
  tcp: 'A reliable internet protocol that checks packets arrive intact and in the exact right order.',
  terraform: 'A tool that lets you create and manage cloud infrastructure using declarative config files instead of clicking dashboards.',
  thread: 'A smaller worker path inside a program; multiple threads share memory to do work in parallel.',
  throughput: 'How much work or data a system successfully finishes per second (higher is better).',
  tls: 'Transport Layer Security — the encryption that keeps HTTPS traffic private and tamper-proof.',
  token: 'A small piece of text/ID representing either a digital login pass or a chunk of text processed by an AI model.',
  transaction: 'A group of database changes treated as all-or-nothing — either every step succeeds or none are saved.',
  transformer: 'The modern deep-learning architecture behind LLMs that pays attention to how words relate across a sentence.',
  tree: 'A branching hierarchy of connected nodes starting from one root (like folders on a computer).',
  ttl: 'Time To Live — an automatic expiration timer telling a cache how long to keep saved data before deleting it.',
  typescript: 'JavaScript with added type labels so mistakes are caught before the code runs.',
  udp: 'A fast, lightweight internet protocol that skips delivery guarantees (ideal for live video and games).',
  variable: 'A labeled container in code that holds a value you can read or update later.',
  vector: 'A list of numbers representing the position or meaning of data (widely used in AI search and embeddings).',
  vm: 'Virtual Machine — a full software-simulated computer running its own operating system inside another computer.',
  wasm: 'WebAssembly — a fast low-level format that lets languages like C++ or Rust run smoothly inside web browsers.',
  websocket: 'A persistent two-way connection between browser and server so updates flow instantly in both directions.',
  xss: 'Cross-Site Scripting — an attack where malicious JavaScript gets injected into a webpage and runs in users’ browsers.',
  yaml: 'A clean, indentation-based text format commonly used for app and DevOps configuration files.',
};

const BIG_O_EXPLAIN = {
  'o(1)': 'Constant time — takes roughly the same fast step count no matter how big the data grows.',
  'o(logn)': 'Logarithmic time — cuts the remaining work in half each step (very fast even on millions of items).',
  'o(n)': 'Linear time — work grows in direct proportion to the number of items (e.g., scanning a list once).',
  'o(nlogn)': 'Linearithmic time — the sweet spot for fast general-purpose sorting algorithms like Merge Sort.',
  'o(n^2)': 'Quadratic time — nested loops where doubling the input makes the work 4× slower.',
  'o(n2)': 'Quadratic time — nested loops where doubling the input makes the work 4× slower.',
  'o(2^n)': 'Exponential time — doubles with every single extra input item; gets slow very quickly.',
};

export function explainConceptSimple(term) {
  const key = String(term || '').toLowerCase().trim();
  if (SIMPLE_GLOSSARY[key]) return SIMPLE_GLOSSARY[key];
  // Handle simple plurals (e.g., "containers" -> "container")
  if (key.endsWith('s') && SIMPLE_GLOSSARY[key.slice(0, -1)]) {
    return SIMPLE_GLOSSARY[key.slice(0, -1)];
  }
  return '';
}

export function explainCodeOrCommandSimple(snippet) {
  const raw = String(snippet || '').trim();
  const compactO = raw.toLowerCase().replace(/\s+/g, '');
  if (BIG_O_EXPLAIN[compactO]) return BIG_O_EXPLAIN[compactO];

  const lower = raw.toLowerCase();
  if (lower.startsWith('docker run')) return 'Downloads (if needed) and starts an app inside an isolated Docker container.';
  if (lower.startsWith('docker build')) return 'Creates a reusable Docker image from your Dockerfile blueprint.';
  if (lower.startsWith('docker compose')) return 'Starts or manages multiple connected containers together from one config file.';
  if (lower.startsWith('docker ')) return 'Manages Docker containers or images from the terminal.';
  if (lower.startsWith('kubectl ')) return 'Sends control commands to inspect or manage a Kubernetes cluster.';
  if (lower.startsWith('git clone')) return 'Downloads a full copy of a Git repository onto your computer.';
  if (lower.startsWith('git commit')) return 'Saves a snapshot of your staged code changes with a descriptive message.';
  if (lower.startsWith('git push')) return 'Uploads your saved local commits to a remote repository like GitHub.';
  if (lower.startsWith('git pull')) return 'Fetches and merges the latest remote code changes into your branch.';
  if (lower.startsWith('git ')) return 'Runs a Git version-control command to track or share code history.';
  if (lower.startsWith('npm install') || lower.startsWith('pnpm install') || lower.startsWith('yarn add')) {
    return 'Downloads and registers project packages/libraries so your code can use them.';
  }
  if (lower.startsWith('pip install') || lower.startsWith('pip3 install')) {
    return 'Installs a Python library into your current environment.';
  }
  if (lower.startsWith('python ') || lower.startsWith('python3 ')) {
    return 'Executes a Python script or module from the command line.';
  }
  if (lower.startsWith('node ')) return 'Runs a JavaScript file directly on your machine using Node.js.';
  if (lower.startsWith('curl ')) return 'Sends an HTTP request from the terminal to test an API or download data.';
  if (lower.startsWith('pytest')) return 'Automatically runs your Python tests to verify your code works as expected.';
  if (lower.startsWith('terraform ')) return 'Creates, previews, or updates cloud infrastructure from config files.';
  if (/^[a-zA-Z_$][a-zA-Z0-9_$]*\(/.test(raw)) return 'Function/method call mentioned in the explanation.';
  return 'Command, expression, or code snippet referenced in this video.';
}
