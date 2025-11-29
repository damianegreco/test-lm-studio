// index.js
require('dotenv').config();
const fs = require('fs/promises');
const path = require('path');
const axios = require('axios');
const { jsonrepair } = require('jsonrepair');
const schema = require('./schema');

// --- CONFIGURATION ---
const CONFIG = {
  lmStudioUrl: process.env.LM_STUDIO_URL,
  modelId: process.env.MODEL_ID,
  inputDir: process.env.INPUT_DIR,
  outputDir: process.env.OUTPUT_DIR,
  batchSize: parseInt(process.env.BATCH_SIZE || '5', 10),
  loopDelay: 10000 // 10 seconds delay between full cycles
};

// --- HELPER FUNCTIONS ---

function deepMerge(target, source) {
  const isObject = (obj) => obj && typeof obj === 'object' && !Array.isArray(obj);
  if (!isObject(target) || !isObject(source)) return source;
  const output = { ...target };
  Object.keys(source).forEach(key => {
    const targetValue = target[key];
    const sourceValue = source[key];
    if (Array.isArray(targetValue) && Array.isArray(sourceValue)) {
      const combined = [...targetValue, ...sourceValue];
      if (combined.every(item => typeof item === 'string' || typeof item === 'number')) {
        output[key] = [...new Set(combined)];
      } else {
        output[key] = combined;
      }
    } else if (isObject(targetValue) && isObject(sourceValue)) {
      output[key] = deepMerge(targetValue, sourceValue);
    } else {
      output[key] = sourceValue;
    }
  });
  return output;
}

function cleanSchemaForAI(schemaObj) {
  const newSchema = {};
  for (const key in schemaObj) {
    if (key.startsWith('_')) continue;
    const value = schemaObj[key];
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      newSchema[key] = cleanSchemaForAI(value);
    } else {
      newSchema[key] = value;
    }
  }
  return newSchema;
}

async function imageToBase64(filePath) {
  const bitmap = await fs.readFile(filePath);
  return Buffer.from(bitmap).toString('base64');
}

function getTimestampString() {
  const now = new Date();
  const pad = (n) => n.toString().padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function callLMStudio(prompt, imagesBase64) {
  const content = [
    { type: "text", text: prompt }
  ];

  for (const imgB64 of imagesBase64) {
    content.push({
      type: "image_url",
      image_url: {
        url: `data:image/jpeg;base64,${imgB64}`
      }
    });
  }

  const payload = {
    model: CONFIG.modelId,
    messages: [
      { role: "system", content: "You are a helpful data extraction assistant. You MUST output ONLY valid JSON code. No markdown, no explanations." },
      { role: "user", content: content }
    ],
    temperature: 0.1,
    max_tokens: -1, // -1 suele significar infinito o maximo contexto en LM Studio
    stream: false,
    // CORRECCIÓN ERROR 400: Eliminamos response_format o usamos 'text'.
    // Al quitarlo, evitamos el error de validación de esquema.
    // response_format: { type: "json_object" } <--- ESTO CAUSABA EL ERROR
  };

  try {
    const response = await axios.post(CONFIG.lmStudioUrl, payload, {
      headers: { 'Content-Type': 'application/json' },
      timeout: 0 // CORRECCIÓN TIMEOUT: 0 significa sin límite de tiempo (infinito)
    });

    let rawContent = response.data.choices[0].message.content;

    // LIMPIEZA EXTRA: Como quitamos el modo JSON estricto, el modelo puede devolver markdown.
    // Quitamos ```json y ``` para ayudar a jsonrepair.
    rawContent = rawContent.replace(/```json/g, '').replace(/```/g, '').trim();

    const repaired = jsonrepair(rawContent);
    return JSON.parse(repaired);

  } catch (error) {
    console.error("❌ Error calling LM Studio:", error.message);
    if (error.response) {
      console.error("   Server Response Status:", error.response.status);
      console.error("   Server Response Data:", JSON.stringify(error.response.data));
    } else if (error.code === 'ECONNABORTED') {
      console.error("   Timeout: La solicitud tardó demasiado.");
    }
    return null;
  }
}

function buildPrompt(sectionKey, sectionSchema, accumulatedData, context) {
  const cleanSchema = { [sectionKey]: cleanSchemaForAI(sectionSchema) };
  const globalInstruction = schema._globalInstruction || "";

  const contextText = `
--- CONTEXT ---
* Folder: ${context.folderName}
* Section: ${sectionKey}
* Batch: ${context.batchIndex + 1} of ${context.totalBatches}
* Current Process Cycle: #${context.cycleCount}
----------------`;

  if (Object.keys(accumulatedData).length === 0) {
    return `${contextText}
GLOBAL INSTRUCTION: ${globalInstruction}

Your task is to fill the JSON object "${sectionKey}" based on the images in this batch.
DESCRIPTION: ${sectionSchema._description || "Extract data."}

CRITICAL RULE: Return ONLY the JSON object following this structure exactly. Do not include markdown formatting:
\`\`\`json
${JSON.stringify(cleanSchema, null, 2)}
\`\`\``;
  } else {
    return `${contextText}
GLOBAL INSTRUCTION: ${globalInstruction}

Your task is to analyze a NEW batch of images and complete or append information to the JSON object already partially extracted.

DATA ALREADY EXTRACTED (Do not repeat, only add new info):
\`\`\`json
${JSON.stringify(accumulatedData, null, 2)}
\`\`\`

INSTRUCTIONS: Based on these NEW images, return a JSON object ONLY with ADDITIONAL or MORE COMPLETE information for section "${sectionKey}". Follow this structure:
\`\`\`json
${JSON.stringify(cleanSchema, null, 2)}
\`\`\``;
  }
}

// --- MAIN LOGIC ---

async function processSection(folderName, imageFiles, sectionKey, sectionSchema, cycleCount) {
  console.log(`  > Processing section: "${sectionKey}"...`);

  const batches = [];
  for (let i = 0; i < imageFiles.length; i += CONFIG.batchSize) {
    batches.push(imageFiles.slice(i, i + CONFIG.batchSize));
  }

  let accumulatedSectionData = {};

  for (let i = 0; i < batches.length; i++) {
    const batchFiles = batches[i];
    console.log(`    - Batch ${i + 1}/${batches.length} (${batchFiles.length} images)`);

    const imagesBase64 = await Promise.all(batchFiles.map(f => imageToBase64(f)));

    const context = {
      folderName,
      batchIndex: i,
      totalBatches: batches.length,
      cycleCount: cycleCount
    };
    const prompt = buildPrompt(sectionKey, sectionSchema, accumulatedSectionData, context);

    console.log(`      -> 📡 Calling AI (Infinite Timeout)...`);
    const result = await callLMStudio(prompt, imagesBase64);

    if (result && result[sectionKey]) {
      accumulatedSectionData = deepMerge(accumulatedSectionData, { [sectionKey]: result[sectionKey] });
      console.log(`      -> ✅ Batch success. Merged data.`);
    } else {
      console.warn(`      -> ⚠️ Failed to extract valid data for batch ${i + 1}.`);
    }
  }

  return accumulatedSectionData;
}

async function processCaseFolder(folderPath, folderName, cycleCount) {
  console.log(`\n=== Processing Folder: ${folderName} (Cycle #${cycleCount}) ===`);
  const startTime = Date.now();

  const files = await fs.readdir(folderPath);
  const imageFiles = files
    .filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f))
    .map(f => path.join(folderPath, f));

  if (imageFiles.length === 0) {
    console.log(`No images found in ${folderName}. Skipping.`);
    return;
  }

  console.log(`Found ${imageFiles.length} images.`);

  let finalResult = {};
  const sectionKeys = Object.keys(schema).filter(k => !k.startsWith('_'));

  for (const key of sectionKeys) {
    const sectionData = await processSection(folderName, imageFiles, key, schema[key], cycleCount);
    finalResult = deepMerge(finalResult, sectionData);
  }

  // Add Metadata
  finalResult._metadata = {
    cycle: cycleCount,
    processedAt: new Date().toISOString(),
    model: CONFIG.modelId,
    sourceFolder: folderName
  };

  // Save Output
  if (!await fs.stat(CONFIG.outputDir).catch(() => false)) {
    await fs.mkdir(CONFIG.outputDir, { recursive: true });
  }

  const timestamp = getTimestampString();
  const outputFilename = `${folderName}_Cycle${cycleCount}_${timestamp}.json`;
  const outputPath = path.join(CONFIG.outputDir, outputFilename);

  await fs.writeFile(outputPath, JSON.stringify(finalResult, null, 2));

  console.log(`✅ Finished "${folderName}". Saved to: ${outputPath}`);
  console.log(`⏱️  Time: ${(Date.now() - startTime) / 1000}s`);
}

async function main() {
  console.log("========================================");
  console.log("   INFINITE IMAGE EXTRACTOR v2.0");
  console.log("========================================");
  console.log(`Input Dir : ${CONFIG.inputDir}`);
  console.log(`Output Dir: ${CONFIG.outputDir}`);
  console.log(`Model     : ${CONFIG.modelId}`);
  console.log("----------------------------------------");

  let cycleCount = 0;

  while (true) {
    cycleCount++;
    // --- CONTADOR DE CICLOS EN CONSOLA ---
    console.log(`\n\n########################################`);
    console.log(`###      STARTING CYCLE #${cycleCount}      ###`);
    console.log(`########################################`);

    const cycleStartTime = Date.now();

    try {
      const entries = await fs.readdir(CONFIG.inputDir, { withFileTypes: true });
      const caseFolders = entries.filter(dirent => dirent.isDirectory());

      if (caseFolders.length === 0) {
        console.log("⚠️ No folders found in input directory.");
      } else {
        console.log(`📂 Found ${caseFolders.length} folders to process.`);
        for (const caseFolder of caseFolders) {
          const folderPath = path.join(CONFIG.inputDir, caseFolder.name);
          await processCaseFolder(folderPath, caseFolder.name, cycleCount);
        }
      }

    } catch (error) {
      console.error("❌ Critical Error in main loop:", error);
    }

    const duration = (Date.now() - cycleStartTime) / 1000;
    console.log(`\n>>> CYCLE #${cycleCount} COMPLETED in ${duration}s <<<`);
    console.log(`Waiting ${CONFIG.loopDelay / 1000} seconds before next cycle...`);

    await sleep(CONFIG.loopDelay);
  }
}

main();